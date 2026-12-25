import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { footerHtml, TRUST } from "./pages.mjs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const partial = read("scripts/social/signup-box.html");
const home = read("index.html");

test("newsletter submits only the address to the published Kit form, by explicit POST", () => {
  assert.match(partial, /<form\b[^>]*method="post"[^>]*action="https:\/\/app\.kit\.com\/forms\/10383632\/subscriptions"/);
  assert.match(partial, /<label for="nlEmail">Email address<\/label>/);
  assert.match(partial, /<input id="nlEmail" name="email_address" type="email" autocomplete="email" required\b/);
  assert.equal((partial.match(/<input\b/g) || []).length, 1);
  assert.match(partial, /<button type="submit">Subscribe<\/button>/);
  assert.match(partial, /Confirm your email to subscribe\. Unsubscribe any time/);
  assert.match(partial, /href="\/privacy\.html#newsletter"/);
  assert.match(partial, /href="https:\/\/ai-attack-news\.kit\.com\/1e6138501e">Hosted signup/);
  assert.match(partial, /href="https:\/\/kit\.com\/features\/forms\?[^"]+"[^>]*>Built with Kit/);
  assert.doesNotMatch(partial, /<script\b|<iframe\b|<img\b|\bsrc=|<link\b|FORM_ID|\bmethod="get"/i);
});

test("homepage build owns the newsletter placement and stylesheet without changing shared asset hashes", () => {
  assert.match(read("src/index.html"), /<!--@newsletter-->/);
  assert.match(read("scripts/build.mjs"), /newsletter: read\("scripts\/social\/signup-box\.html"\)/);
  const hash = createHash("sha1").update(read("assets/newsletter.css")).digest("hex").slice(0, 8);
  assert.ok(home.includes(partial.trim()), "generated homepage contains the actual signup partial");
  assert.equal((home.match(/id="newsletter"/g) || []).length, 1);
  assert.ok(home.indexOf('id="latest"') < home.indexOf('id="newsletter"'));
  assert.ok(home.indexOf('id="newsletter"') < home.indexOf('id="stats"'));
  assert.ok(home.includes('/assets/newsletter.css?v=' + hash));
  assert.match(home, /href="#newsletter">Weekly newsletter/);
});

test("all generated story and trust-page footers link to signup without adding provider scripts", () => {
  const link = '<a href="/#newsletter">Newsletter</a>';
  assert.ok(footerHtml().includes(link));
  const paths = [...readdirSync(new URL("../news/", import.meta.url)).filter((p) => p.endsWith(".html")).map((p) => "news/" + p), ...TRUST.map((p)=>p.slug+".html"), "cases.html"];
  for (const path of paths) {
    const h = read(path);
    assert.equal(h.split(link).length - 1, 1, path);
    assert.doesNotMatch(h, /<script[^>]*src="[^"]*(?:convertkit\.com|\.kit\.com)/i, path);
  }
});

test("source and generated privacy policy disclose Kit, consent, unsubscribe and removal", () => {
  for (const path of ["src/pages/privacy.html","privacy.html"]) {
    const h = read(path);
    assert.match(h, /<h2 id="newsletter">Newsletter<\/h2>/);
    assert.match(h, /your email address is sent to Kit/);
    assert.match(h, /confirmation email and, if you confirm/);
    assert.match(h, /https:\/\/kit\.com\/privacy/);
    assert.match(h, /unsubscribe using the link in every newsletter/);
    assert.match(h, /contact@aiattacknews\.com/);
  }
});
