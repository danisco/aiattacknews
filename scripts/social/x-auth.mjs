// One-time helper: authorize the X app as the account that will post (run it while signed in to that account in your browser).
//   X_CLIENT_ID=... X_CLIENT_SECRET=... node scripts/social/x-auth.mjs
// Opens a local listener on 127.0.0.1:8080, prints an authorize URL, catches the redirect and prints the refresh token.
// Paste the refresh token into the repo secret X_REFRESH_TOKEN. It is never written to disk by this script.
// Scopes: tweet.read tweet.write users.read media.write offline.access (no DMs, no follows, no likes).
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
const id = process.env.X_CLIENT_ID, secret = process.env.X_CLIENT_SECRET;
if (!id || !secret) { console.error("Set X_CLIENT_ID and X_CLIENT_SECRET"); process.exit(1); }
const redirect = "http://127.0.0.1:8080/callback";
const verifier = randomBytes(48).toString("base64url"), state = randomBytes(16).toString("hex");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const url = "https://x.com/i/oauth2/authorize?" + new URLSearchParams({ response_type: "code", client_id: id, redirect_uri: redirect, scope: "tweet.read tweet.write users.read media.write offline.access", state, code_challenge: challenge, code_challenge_method: "S256" });
console.log("Open this URL while signed in to the posting account, then press Authorize:\n\n" + url + "\n");
http.createServer(async (req, res) => {
  const u = new URL(req.url, redirect);
  if (u.pathname !== "/callback") { res.writeHead(404).end(); return; }
  if (u.searchParams.get("state") !== state || !u.searchParams.get("code")) { res.writeHead(400).end("bad state"); return; }
  const r = await fetch("https://api.x.com/2/oauth2/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from(id + ":" + secret).toString("base64") }, body: new URLSearchParams({ grant_type: "authorization_code", code: u.searchParams.get("code"), redirect_uri: redirect, code_verifier: verifier, client_id: id }) });
  const j = await r.json();
  res.writeHead(200, { "Content-Type": "text/plain" }).end(j.refresh_token ? "Done. Return to the terminal." : "Failed: " + JSON.stringify(j));
  if (j.refresh_token) console.log("Scopes granted:", j.scope, "\nX_REFRESH_TOKEN=" + j.refresh_token + "\n(Copy it into the GitHub secret now; it is shown once.)");
  else console.error(j);
  process.exit(j.refresh_token ? 0 : 1);
}).listen(8080, "127.0.0.1");
