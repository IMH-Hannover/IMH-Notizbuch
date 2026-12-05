// Geheimnisse und Verschlüsselung (Vorlage: IMH Chat, functions/konnektor/geheim.js).
// Werte im Secret Manager des Projekts imh-notizbuch: CONNECTOR_GOOGLE_CLIENT_ID, CONNECTOR_GOOGLE_CLIENT_SECRET, CONNECTOR_SCHLUESSEL.
// Sie werden zur Laufzeit gelesen (Zugangstoken vom Metadatenserver von Cloud Run), damit das Veröffentlichen nicht
// scheitert, solange sie fehlen; dann meldet der Connector „noch nicht eingerichtet“. Eine gleichnamige
// Umgebungsvariable hat Vorrang (Tests).
"use strict";
const crypto = require("crypto");

const PROJEKT = process.env.GOOGLE_CLOUD_PROJECT || "imh-notizbuch";
const CACHE_MS = 5 * 60 * 1000;
const cache = new Map();
let tokenQuelle = null; // für Tests austauschbar

async function zugriffstoken() {
  if (tokenQuelle) return tokenQuelle();
  const r = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", { headers: { "Metadata-Flavor": "Google" } });
  if (!r.ok) throw new Error("Metadatenserver " + r.status);
  return (await r.json()).access_token;
}

class NichtEingerichtet extends Error {
  constructor(was) { super(was + " ist noch nicht eingerichtet"); this.nichtEingerichtet = true; }
}

async function lesen(name) {
  if (process.env[name]) return process.env[name];
  const c = cache.get(name);
  if (c && Date.now() - c.zeit < (c.wert == null ? 60000 : CACHE_MS)) return c.wert;
  let wert = null;
  try {
    const r = await fetch(`https://secretmanager.googleapis.com/v1/projects/${PROJEKT}/secrets/${name}/versions/latest:access`, { headers: { Authorization: "Bearer " + await zugriffstoken() } });
    if (r.ok) wert = Buffer.from((await r.json()).payload.data, "base64").toString("utf8").trim();
    else console.warn("Secret " + name + ": " + r.status);
  } catch (e) { console.warn("Secret " + name + ": " + e.message); }
  cache.set(name, { wert, zeit: Date.now() });
  return wert;
}
async function pflicht(name, was) {
  const w = await lesen(name);
  if (!w) throw new NichtEingerichtet(was || name);
  return w;
}

/* AES-256-GCM mit CONNECTOR_SCHLUESSEL (32 Byte, base64) */
async function schluessel() {
  const k = Buffer.from(await pflicht("CONNECTOR_SCHLUESSEL", "Der Connector-Schlüssel"), "base64");
  if (k.length !== 32) throw new NichtEingerichtet("Der Connector-Schlüssel (32 Byte, base64)");
  return k;
}
async function verschluesseln(text) {
  const k = await schluessel(), iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const daten = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
  return { v: 1, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), daten: daten.toString("base64") };
}
async function entschluesseln(o) {
  const d = crypto.createDecipheriv("aes-256-gcm", await schluessel(), Buffer.from(o.iv, "base64"));
  d.setAuthTag(Buffer.from(o.tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(o.daten, "base64")), d.final()]).toString("utf8");
}
const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const zufall = (n = 32) => crypto.randomBytes(n).toString("base64url");

module.exports = { lesen, pflicht, NichtEingerichtet, verschluesseln, entschluesseln, sha256, zufall, _setzeTokenQuelle: (f) => { tokenQuelle = f; }, _leeren: () => cache.clear() };
