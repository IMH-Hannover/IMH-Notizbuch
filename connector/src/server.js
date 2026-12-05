// HTTP-Eingang des Claude-Connectors „IMH Notizbuch“ (Cloud Run, Projekt imh-notizbuch):
//   /mcp  MCP (Streamable HTTP, zustandslos, Antworten als JSON)
//   /.well-known/oauth-protected-resource  /.well-known/oauth-authorization-server
//   /oauth/register  /oauth/authorize  /oauth/google-callback  /oauth/token  /oauth/revoke
"use strict";
const express = require("express");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const Au = require("./auth");
const { erstelleServer } = require("./mcp");

function erstelleApp({ lager, fetchFn = globalThis.fetch, apiFetch = globalThis.fetch } = {}) {
  if (!lager) { const { Firestore } = require("@google-cloud/firestore"); lager = Au.firestoreLager(new Firestore({ ignoreUndefinedProperties: true })); }
  const auth = Au.erstelleAuth({ lager, fetchFn });
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  app.use(express.json({ limit: "4mb" }), express.urlencoded({ extended: false }));
  app.use((req, res, next) => {
    Au.setzeBasis("https://" + req.get("host"));
    res.set({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID",
      "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, MCP-Protocol-Version", "Access-Control-Max-Age": "86400", "Cache-Control": "no-store" });
    if (req.method === "OPTIONS") return res.status(204).send("");
    next();
  });
  const w = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
    console.error("Connector", req.path, e);
    if (res.headersSent) return;
    if (e.nichtEingerichtet && req.path.startsWith("/oauth/")) return Au.seite(res, 503, "Connector noch nicht eingerichtet", "<p>" + e.message + "</p>");
    res.status(500).json({ error: "server_error", error_description: e.nichtEingerichtet ? e.message : "Interner Fehler" });
  });

  app.post("/mcp", w(async (req, res) => {
    const email = await auth.pruefeToken(req.headers.authorization);
    if (!email) return Au.nichtAngemeldet(res, req.headers.authorization ? "Token ungültig oder abgelaufen" : null);
    const ctx = { email, token: (neu) => auth.googleZugang(email, neu), fetch: apiFetch };
    const server = erstelleServer(ctx);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }));
  app.all("/mcp", (req, res) => res.set("Allow", "POST").status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Nur POST (zustandsloser Server, kein SSE-Strom)" }, id: null }));
  app.get(/^\/\.well-known\/oauth-protected-resource(\/mcp)?$/, (req, res) => res.json(Au.metadatenResource()));
  app.get(/^\/\.well-known\/(oauth-authorization-server|openid-configuration)(\/mcp)?$/, (req, res) => res.json(Au.metadatenServer()));
  app.post("/oauth/register", w(auth.registrieren));
  app.get("/oauth/authorize", w(auth.autorisieren));
  app.get("/oauth/google-callback", w(auth.googleRueckruf));
  app.post("/oauth/token", w(auth.token));
  app.post("/oauth/revoke", w(auth.widerrufen));
  app.get("/", (req, res) => res.json({ name: "IMH Notizbuch – Claude-Connector", mcp: Au.mcpUrl() }));
  app.use((req, res) => res.status(404).json({ error: "not_found" }));
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 8080;
  erstelleApp().listen(port, () => console.log("Connector bereit auf Port " + port));
}
module.exports = { erstelleApp };
