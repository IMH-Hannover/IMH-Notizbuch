// OAuth 2.1 für den Claude-Connector (Vorlage: IMH Chat, functions/konnektor/auth.js):
//  - Metadaten: /.well-known/oauth-protected-resource (RFC 9728), /.well-known/oauth-authorization-server (RFC 8414)
//  - Registrierung: POST /oauth/register (RFC 7591), Anmeldung: GET /oauth/authorize (Code-Flow mit PKCE S256)
//    → Google-Anmeldung → GET /oauth/google-callback, Token: POST /oauth/token, Widerruf: POST /oauth/revoke
// Gespeichert wird nur serverseitig (Firestore): Clients, offene Anfragen, Codes und Token als SHA-256-Hash,
// der Google-Refresh-Token der Person AES-256-GCM-verschlüsselt. Die Person ist ihre E-Mail-Adresse.
"use strict";
const G = require("./geheim");

const DOMAINS = ["imh-hannover.de", "imh-finance.de", "fintera.de"];
const emailOk = (e) => typeof e === "string" && DOMAINS.some((d) => e.toLowerCase().endsWith("@" + d));
let BASIS = (process.env.CONNECTOR_BASIS || "").replace(/\/+$/, "");
const basis = () => BASIS;
const mcpUrl = () => BASIS + "/mcp";
function setzeBasis(b) { if (!BASIS && b) BASIS = b.replace(/\/+$/, ""); }
const GOOGLE_AUTH = process.env.CONNECTOR_GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = process.env.CONNECTOR_GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
const GOOGLE_SCOPES = ["openid", "email", "profile", "https://www.googleapis.com/auth/drive"];
const SCOPE = "notizbuch";
const DAUER = { anfrage: 15 * 60e3, code: 5 * 60e3, access: 3600e3, refresh: 90 * 864e5, gnade: 10 * 60e3 };
const K = { clients: "_connector_clients", anfragen: "_connector_anfragen", codes: "_connector_codes", tokens: "_connector_tokens", nutzer: "_connector_nutzer" };

/* Weiterleitungsadressen: claude.ai/claude.com und lokale Rückrufe (Claude Code, Claude Desktop) */
const FESTE_REDIRECTS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
function redirectErlaubt(uri) {
  if (FESTE_REDIRECTS.includes(uri)) return true;
  let u; try { u = new URL(uri); } catch { return false; }
  if (u.protocol !== "http:" || u.username || u.password || u.hash) return false;
  return u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
}

/* Speicher: Firestore (Produktion) oder Map (Tests) */
function firestoreLager(db) {
  const r = (k, id) => db.collection(k).doc(id);
  return {
    hol: async (k, id) => { const s = await r(k, id).get(); return s.exists ? s.data() : null; },
    setze: (k, id, d) => r(k, id).set(d),
    ergaenze: (k, id, d) => r(k, id).set(d, { merge: true }),
    loesche: (k, id) => r(k, id).delete(),
    nimm: (k, id) => db.runTransaction(async (tx) => { const s = await tx.get(r(k, id)); if (!s.exists) return null; tx.delete(r(k, id)); return s.data(); }),
    verbrauche: (k, id, t, bis) => db.runTransaction(async (tx) => { const s = await tx.get(r(k, id)); if (!s.exists) return null; const d = s.data();
      if (!d.verbrauchtAm) tx.update(r(k, id), { verbrauchtAm: t, loeschenAm: new Date(bis) }); return d; })
  };
}
function speicherLager() {
  const m = new Map(), key = (k, id) => k + "/" + id, kopie = (d) => d == null ? null : JSON.parse(JSON.stringify(d));
  return {
    m,
    hol: async (k, id) => kopie(m.get(key(k, id))),
    setze: async (k, id, d) => { m.set(key(k, id), kopie(d)); },
    ergaenze: async (k, id, d) => { m.set(key(k, id), { ...(m.get(key(k, id)) || {}), ...kopie(d) }); },
    loesche: async (k, id) => { m.delete(key(k, id)); },
    nimm: async (k, id) => { const d = m.get(key(k, id)); m.delete(key(k, id)); return kopie(d) || null; },
    verbrauche: async (k, id, t, bis) => { const d = m.get(key(k, id)); if (!d) return null; const alt = kopie(d); if (!d.verbrauchtAm) { d.verbrauchtAm = t; d.loeschenAm = new Date(bis); } return alt; }
  };
}

const crypto = require("crypto");
const pkceOk = (verifier, challenge) => typeof verifier === "string" && /^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)
  && typeof challenge === "string" && crypto.createHash("sha256").update(verifier).digest("base64url") === challenge;

/* id_token direkt vom Token-Endpunkt (TLS): Prüfung der Angaben genügt (OpenID Connect Core 3.1.3.7) */
function idTokenLesen(jwt, clientId, jetzt = Date.now()) {
  const teile = String(jwt || "").split(".");
  if (teile.length < 2) throw new Error("kein id_token");
  const p = JSON.parse(Buffer.from(teile[1], "base64url").toString("utf8"));
  if (!["https://accounts.google.com", "accounts.google.com"].includes(p.iss)) throw new Error("Aussteller falsch");
  if (p.aud !== clientId && !(Array.isArray(p.aud) && p.aud.includes(clientId))) throw new Error("Empfänger falsch");
  if (!p.exp || p.exp * 1000 < jetzt - 60e3) throw new Error("id_token abgelaufen");
  return p;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function seite(res, status, titel, text) {
  res.status(status).set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "X-Frame-Options": "DENY" });
  res.send(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>IMH Notizbuch – ${esc(titel)}</title>
<style>body{font-family:system-ui,sans-serif;background:#f6f3ee;color:#1d1f24;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{background:#fff;border-radius:16px;padding:28px 24px;max-width:440px;margin:16px;box-shadow:0 4px 24px rgba(0,0,0,.08)}h1{font-size:20px;color:#243a5e;margin:0 0 12px}p{line-height:1.5}</style></head>
<body><main><h1>${esc(titel)}</h1>${text}</main></body></html>`);
}
function json(res, status, d) { res.status(status).set({ "Cache-Control": "no-store", "Content-Type": "application/json" }).send(JSON.stringify(d)); }
const zurueck = (uri, p) => { const u = new URL(uri); for (const [k, v] of Object.entries(p)) if (v != null) u.searchParams.set(k, v); return u.toString(); };

function metadatenResource() {
  return { resource: mcpUrl(), authorization_servers: [BASIS], bearer_methods_supported: ["header"], scopes_supported: [SCOPE], resource_name: "IMH Notizbuch", resource_documentation: BASIS + "/" };
}
function metadatenServer() {
  return {
    issuer: BASIS, authorization_endpoint: BASIS + "/oauth/authorize", token_endpoint: BASIS + "/oauth/token", registration_endpoint: BASIS + "/oauth/register",
    revocation_endpoint: BASIS + "/oauth/revoke", response_types_supported: ["code"], response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"], revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: [SCOPE], service_documentation: BASIS + "/"
  };
}
function nichtAngemeldet(res, fehler) {
  const meta = BASIS + "/.well-known/oauth-protected-resource/mcp";
  const ascii = (t) => String(t).replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^\x20-\x7e]|"/g, "");
  res.status(401).set({
    "WWW-Authenticate": `Bearer resource_metadata="${meta}"` + (fehler ? `, error="invalid_token", error_description="${ascii(fehler)}"` : ""),
    "Cache-Control": "no-store", "Content-Type": "application/json"
  }).send(JSON.stringify({ error: "invalid_token", error_description: fehler || "Anmeldung erforderlich" }));
}

/* deps: lager, fetchFn, jetzt() */
function erstelleAuth(deps) {
  const { lager } = deps, fetchFn = deps.fetchFn || fetch, jetzt = deps.jetzt || Date.now;
  const zugaenge = new Map(); // E-Mail → { token, ablauf } (Google-Zugangstoken, im Speicher der Instanz)

  async function googleKonfig() {
    const [id, geheimnis, schl] = await Promise.all(["CONNECTOR_GOOGLE_CLIENT_ID", "CONNECTOR_GOOGLE_CLIENT_SECRET", "CONNECTOR_SCHLUESSEL"].map((n) => G.lesen(n)));
    return id && geheimnis && schl ? { id, geheimnis } : null;
  }

  async function registrieren(req, res) {
    const b = req.body && typeof req.body === "object" ? req.body : {};
    const uris = b.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every((u) => typeof u === "string" && u.length < 500 && redirectErlaubt(u)))
      return json(res, 400, { error: "invalid_redirect_uri", error_description: "Erlaubt sind nur die Rückruf-Adressen von claude.ai/claude.com und lokale Adressen (localhost)." });
    const methode = b.token_endpoint_auth_method || "client_secret_basic";
    if (!["none", "client_secret_post", "client_secret_basic"].includes(methode)) return json(res, 400, { error: "invalid_client_metadata", error_description: "token_endpoint_auth_method nicht unterstützt" });
    const grants = b.grant_types || ["authorization_code", "refresh_token"];
    if (!Array.isArray(grants) || grants.some((g) => !["authorization_code", "refresh_token"].includes(g))) return json(res, 400, { error: "invalid_client_metadata", error_description: "grant_types nicht unterstützt" });
    const id = "nb-" + G.zufall(16), geheim = methode === "none" ? null : G.zufall(32), t0 = jetzt();
    const name = String(b.client_name || "").slice(0, 200);
    await lager.setze(K.clients, id, { redirectUris: uris, methode, geheimHash: geheim ? G.sha256(geheim) : null, name, erstellt: t0 });
    json(res, 201, {
      client_id: id, client_id_issued_at: Math.floor(t0 / 1000), redirect_uris: uris, token_endpoint_auth_method: methode,
      grant_types: grants, response_types: ["code"], client_name: name || undefined, scope: SCOPE,
      ...(geheim ? { client_secret: geheim, client_secret_expires_at: 0 } : {})
    });
  }

  async function autorisieren(req, res) {
    const q = req.query || {};
    const client = q.client_id ? await lager.hol(K.clients, String(q.client_id)) : null;
    if (!client) return seite(res, 400, "Unbekannte Anwendung", "<p>Diese Anwendung ist nicht registriert. Bitte den Connector in Claude entfernen und neu hinzufügen.</p>");
    const redirect = String(q.redirect_uri || (client.redirectUris.length === 1 ? client.redirectUris[0] : ""));
    if (!client.redirectUris.includes(redirect) || !redirectErlaubt(redirect)) return seite(res, 400, "Ungültige Rückruf-Adresse", "<p>Die Rückruf-Adresse ist für diese Anwendung nicht freigegeben.</p>");
    const fehler = (error, text) => res.redirect(302, zurueck(redirect, { error, error_description: text, state: q.state, iss: BASIS }));
    if (q.response_type !== "code") return fehler("unsupported_response_type", "Nur response_type=code");
    if (!q.code_challenge || q.code_challenge_method !== "S256" || !/^[A-Za-z0-9\-_]{43,128}$/.test(String(q.code_challenge))) return fehler("invalid_request", "PKCE mit S256 ist Pflicht");
    if (q.resource && ![mcpUrl(), BASIS, BASIS + "/", mcpUrl() + "/"].includes(String(q.resource))) return fehler("invalid_target", "Unbekannte Ressource");
    const gk = await googleKonfig();
    if (!gk) return seite(res, 503, "Connector noch nicht eingerichtet", "<p>Der Claude-Connector für das IMH Notizbuch ist noch nicht fertig eingerichtet (Google-Anmeldung bzw. Schlüssel fehlen, siehe connector/README.md).</p>");
    const id = G.zufall(24);
    await lager.setze(K.anfragen, id, {
      clientId: String(q.client_id), redirectUri: redirect, challenge: String(q.code_challenge), state: q.state != null ? String(q.state) : null,
      resource: q.resource ? String(q.resource) : null, ablauf: jetzt() + DAUER.anfrage, loeschenAm: new Date(jetzt() + DAUER.anfrage)
    });
    const u = new URL(GOOGLE_AUTH);
    Object.entries({ client_id: gk.id, redirect_uri: BASIS + "/oauth/google-callback", response_type: "code", scope: GOOGLE_SCOPES.join(" "),
      access_type: "offline", prompt: "consent", include_granted_scopes: "true", state: id }).forEach(([k, v]) => u.searchParams.set(k, v));
    res.set("Cache-Control", "no-store").redirect(302, u.toString());
  }

  async function googleRueckruf(req, res) {
    const q = req.query || {};
    const anfrage = q.state ? await lager.nimm(K.anfragen, String(q.state)) : null;
    if (!anfrage || anfrage.ablauf < jetzt()) return seite(res, 400, "Anmeldung abgelaufen", "<p>Die Anmeldung hat zu lange gedauert oder wurde schon benutzt. Bitte in Claude noch einmal auf „Verbinden“ tippen.</p>");
    const fehler = (error, text) => res.redirect(302, zurueck(anfrage.redirectUri, { error, error_description: text, state: anfrage.state, iss: BASIS }));
    if (q.error || !q.code) return fehler("access_denied", "Google-Anmeldung abgebrochen");
    const gk = await googleKonfig();
    if (!gk) return seite(res, 503, "Connector noch nicht eingerichtet", "<p>Die Google-Anmeldung des Connectors ist nicht eingerichtet.</p>");
    let tok, id;
    try {
      const r = await fetchFn(GOOGLE_TOKEN, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code: String(q.code), client_id: gk.id, client_secret: gk.geheimnis, redirect_uri: BASIS + "/oauth/google-callback", grant_type: "authorization_code" }) });
      tok = await r.json();
      if (!r.ok) throw new Error(tok.error_description || tok.error || ("Google " + r.status));
      id = idTokenLesen(tok.id_token, gk.id, jetzt());
    } catch (e) {
      console.warn("Google-Anmeldung", e.message);
      return seite(res, 502, "Anmeldung fehlgeschlagen", "<p>Google hat die Anmeldung nicht bestätigt. Bitte noch einmal versuchen.</p>");
    }
    const email = String(id.email || "").toLowerCase();
    if ((id.email_verified !== true && id.email_verified !== "true") || !emailOk(email))
      return seite(res, 403, "Kein IMH-Konto", `<p>Mit <b>${esc(email || "diesem Konto")}</b> geht es nicht. Bitte mit dem Google-Konto von IMH anmelden (@imh-hannover.de, @imh-finance.de oder @fintera.de).</p>`);
    const scopes = String(tok.scope || "").split(/\s+/).filter(Boolean);
    if (!scopes.includes("https://www.googleapis.com/auth/drive"))
      return seite(res, 403, "Google Drive nicht freigegeben", "<p>Ohne Zugriff auf Google Drive kann der Connector die Notizen nicht lesen. Bitte in Claude noch einmal verbinden und bei Google den Haken bei Drive setzen.</p>");
    const eintrag = { email, scopes, aktualisiert: jetzt(), name: String(id.name || "") };
    if (tok.refresh_token) eintrag.google = await G.verschluesseln(tok.refresh_token);
    else if (!(await lager.hol(K.nutzer, email))?.google) return seite(res, 502, "Anmeldung unvollständig", "<p>Google hat keinen dauerhaften Zugang geliefert. Bitte noch einmal verbinden.</p>");
    await lager.ergaenze(K.nutzer, email, eintrag);
    if (tok.access_token) zugaenge.set(email, { token: tok.access_token, ablauf: jetzt() + (Number(tok.expires_in) || 3000) * 1000 - 120e3 });
    const code = G.zufall(32);
    await lager.setze(K.codes, G.sha256(code), {
      uid: email, clientId: anfrage.clientId, redirectUri: anfrage.redirectUri, challenge: anfrage.challenge, resource: anfrage.resource,
      ablauf: jetzt() + DAUER.code, loeschenAm: new Date(jetzt() + DAUER.code)
    });
    res.set("Cache-Control", "no-store").redirect(302, zurueck(anfrage.redirectUri, { code, state: anfrage.state, iss: BASIS }));
  }

  async function tokenPaar(uid, clientId) {
    const access = "nb_at_" + G.zufall(32), refresh = "nb_rt_" + G.zufall(32), t = jetzt();
    await Promise.all([
      lager.setze(K.tokens, G.sha256(access), { art: "access", uid, clientId, ablauf: t + DAUER.access, loeschenAm: new Date(t + DAUER.access) }),
      lager.setze(K.tokens, G.sha256(refresh), { art: "refresh", uid, clientId, ablauf: t + DAUER.refresh, loeschenAm: new Date(t + DAUER.refresh) })
    ]);
    return { access_token: access, token_type: "Bearer", expires_in: DAUER.access / 1000, refresh_token: refresh, scope: SCOPE };
  }

  async function clientPruefen(req) {
    const b = req.body || {};
    let id = b.client_id, geheim = b.client_secret;
    const h = String((req.headers && req.headers.authorization) || "");
    if (/^basic /i.test(h)) { const [i, s] = Buffer.from(h.slice(6), "base64").toString("utf8").split(":"); id = decodeURIComponent(i || ""); geheim = decodeURIComponent(s || ""); }
    if (!id) return null;
    const c = await lager.hol(K.clients, String(id));
    if (!c) return null;
    if (c.geheimHash && (!geheim || G.sha256(geheim) !== c.geheimHash)) return null;
    return { id: String(id), ...c };
  }
  const aktiv = async (uid) => { const n = await lager.hol(K.nutzer, uid); return !!(n && n.google && emailOk(uid)); };

  async function token(req, res) {
    const b = req.body && typeof req.body === "object" ? req.body : {};
    const client = await clientPruefen(req);
    if (!client) return json(res, 401, { error: "invalid_client", error_description: "Unbekannter Client" });
    if (b.grant_type === "authorization_code") {
      const c = b.code ? await lager.nimm(K.codes, G.sha256(String(b.code))) : null;
      if (!c || c.ablauf < jetzt()) return json(res, 400, { error: "invalid_grant", error_description: "Code ungültig oder abgelaufen" });
      if (c.clientId !== client.id) return json(res, 400, { error: "invalid_grant", error_description: "Code gehört zu einem anderen Client" });
      if (b.redirect_uri && b.redirect_uri !== c.redirectUri) return json(res, 400, { error: "invalid_grant", error_description: "redirect_uri passt nicht" });
      if (!pkceOk(b.code_verifier, c.challenge)) return json(res, 400, { error: "invalid_grant", error_description: "PKCE-Prüfung fehlgeschlagen" });
      if (!(await aktiv(c.uid))) return json(res, 400, { error: "invalid_grant", error_description: "Konto nicht aktiv" });
      return json(res, 200, await tokenPaar(c.uid, client.id));
    }
    if (b.grant_type === "refresh_token") {
      const t0 = jetzt(), r = b.refresh_token ? await lager.verbrauche(K.tokens, G.sha256(String(b.refresh_token)), t0, t0 + DAUER.gnade) : null;
      if (!r || r.art !== "refresh" || r.ablauf < t0 || (r.verbrauchtAm && t0 - r.verbrauchtAm > DAUER.gnade)) return json(res, 400, { error: "invalid_grant", error_description: "Refresh-Token ungültig oder abgelaufen" });
      if (r.clientId !== client.id) return json(res, 400, { error: "invalid_grant", error_description: "Token gehört zu einem anderen Client" });
      if (!(await aktiv(r.uid))) return json(res, 400, { error: "invalid_grant", error_description: "Konto nicht aktiv" });
      return json(res, 200, await tokenPaar(r.uid, client.id));
    }
    return json(res, 400, { error: "unsupported_grant_type" });
  }

  async function widerrufen(req, res) {
    const b = req.body || {};
    if (b.token) {
      const h = G.sha256(String(b.token)), t = await lager.hol(K.tokens, h), client = await clientPruefen(req);
      if (t && client && t.clientId === client.id) await lager.loesche(K.tokens, h);
    }
    res.status(200).set("Cache-Control", "no-store").send("");
  }

  /* Bearer-Token prüfen → E-Mail oder null */
  async function pruefeToken(header) {
    const m = /^Bearer\s+(\S+)$/i.exec(String(header || ""));
    if (!m) return null;
    const t = await lager.hol(K.tokens, G.sha256(m[1]));
    if (!t || t.art !== "access" || t.ablauf < jetzt()) return null;
    return t.uid;
  }

  /* Google-Zugangstoken der Person (aus dem gespeicherten Refresh-Token, zwischengespeichert) */
  async function googleZugang(email, neu = false) {
    const z = zugaenge.get(email);
    if (!neu && z && z.ablauf > jetzt()) return z.token;
    const n = await lager.hol(K.nutzer, email);
    if (!n || !n.google) throw Object.assign(new Error("Google-Zugang fehlt – bitte den Connector in Claude neu verbinden."), { anmelden: true });
    const gk = await googleKonfig();
    if (!gk) throw new G.NichtEingerichtet("Die Google-Anmeldung des Connectors");
    const r = await fetchFn(GOOGLE_TOKEN, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: gk.id, client_secret: gk.geheimnis, refresh_token: await G.entschluesseln(n.google), grant_type: "refresh_token" }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      if (j.error === "invalid_grant") { await lager.ergaenze(K.nutzer, email, { google: null }); throw Object.assign(new Error("Google-Zugang abgelaufen oder widerrufen – bitte den Connector in Claude neu verbinden."), { anmelden: true }); }
      throw new Error("Google-Anmeldung gerade nicht erreichbar (" + (j.error || r.status) + ")");
    }
    zugaenge.set(email, { token: j.access_token, ablauf: jetzt() + (Number(j.expires_in) || 3000) * 1000 - 120e3 });
    return j.access_token;
  }

  return { registrieren, autorisieren, googleRueckruf, token, widerrufen, pruefeToken, googleZugang };
}

module.exports = { erstelleAuth, firestoreLager, speicherLager, pkceOk, idTokenLesen, metadatenResource, metadatenServer, nichtAngemeldet, seite, redirectErlaubt, emailOk, basis, mcpUrl, setzeBasis, GOOGLE_SCOPES, K, DAUER };
