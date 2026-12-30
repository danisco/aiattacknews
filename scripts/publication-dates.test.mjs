import test from "node:test";
import assert from "node:assert/strict";
import { articleDates, publicationDateLabel, syncPublicationByline } from "./publication-dates.mjs";
import { renderPage } from "./autopublish.mjs";

const stamp = "2026-12-25T15:03:46-05:00";
const item = { date: "2026-12-23", updated: "2026-12-23", publishedAt: stamp };
test("source date is not the page publication date", () => {
  assert.deepEqual(articleDates(item), { published: stamp, modified: stamp });
  assert.equal(item.date, "2026-12-23");
});
test("retain true later correction and upgrade times", () => {
  const correction = "2026-12-25T16:05:00-05:00";
  const later = "2026-12-26T04:00:00Z";
  assert.deepEqual(articleDates(item, [correction]), { published: stamp, modified: correction });
  assert.deepEqual(articleDates({ ...item, upgradedAt: later }, [correction]), { published: stamp, modified: later });
  assert.deepEqual(articleDates(item, [], [correction]), { published: stamp, modified: correction });
});
test("later date-only update retains its precision; event date cannot predate the page", () => {
  assert.deepEqual(articleDates({ ...item, updated: "2026-12-27" }), { published: stamp, modified: "2026-12-27" });
  assert.deepEqual(articleDates({ ...item, updated: "2026-12-25" }), { published: stamp, modified: stamp });
  assert.deepEqual(articleDates({ ...item, updated: "2026-12-26" }, ["2026-12-26T07:00:00-05:00"]), { published: stamp, modified: "2026-12-26T07:00:00-05:00" });
});
test("time zone comparison and ET display handle UTC date rollover", () => {
  const publishedAt = "2026-12-26T02:00:00Z";
  assert.deepEqual(articleDates({ ...item, publishedAt, updated: "2026-12-25" }), { published: publishedAt, modified: publishedAt });
  assert.match(publicationDateLabel(publishedAt), /December 25, 2026.*9:00 PM ET/);
});
test("legacy articles without a reliable timestamp keep historical dates", () => {
  const byline = '<p class="meta">Published <time datetime="2026-11-23">November 23, 2026</time> · Updated <time datetime="2026-11-24">November 24, 2026</time></p>';
  for (const publishedAt of [undefined, "", "2026-12-25", "invalid"]) {
    assert.equal(articleDates({ ...item, publishedAt }), null);
    assert.equal(syncPublicationByline(byline, null), byline);
  }
});
test("byline replacement is scoped, accurate and idempotent", () => {
  const byline = '<p class="meta">Published <time datetime="2026-12-23">December 23, 2026</time> · Updated <time datetime="2026-12-23">December 23, 2026</time></p>';
  const body = '<p>Event date: <time datetime="2026-12-23">December 23, 2026</time>.</p>';
  const dates = articleDates(item), h = syncPublicationByline(byline+body, dates);
  assert.equal((h.match(new RegExp(stamp,"g")) || []).length, 2);
  assert.match(h, /December 25, 2026.*3:03 PM ET/);
  assert.ok(h.endsWith(body));
  assert.equal(syncPublicationByline(h, dates), h);
});
test("new article renderer uses matching NewsArticle and visible timestamps", () => {
  const page = renderPage({ slug: "sample-test", news: { ...item, title: "Example", summary: "Example", section: "AI defense", sources: [{name:"Example",url:"https://example.com/info"}] }, page: {sections:[]} });
  const json = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);
  assert.equal(json.datePublished, stamp);
  assert.equal(json.dateModified, stamp);
  assert.match(page, /Published <time datetime="2026-12-25T15:03:46-05:00">December 25, 2026/);
});
