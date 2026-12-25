// Article timestamps describe when this site published/updated the page, not
// the event or source date (news.date). Preserve dates on historical articles
// without a recorded publication timestamp; do not invent a time for edits.
const TZ = "America/New_York";
const dateOnly = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s));
const timestamp = (s) => typeof s === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s) &&
  Number.isFinite(Date.parse(s));
const etDay = (s) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(s));
const day = (s) => dateOnly(s) ? s : etDay(s);

// A later known day supersedes an earlier timestamp; on the same day prefer
// the precise recorded time. Never turn date-only data into a fictional hour.
function newer(a, b) {
  if (!timestamp(b) && !dateOnly(b)) return a;
  if (timestamp(a) && timestamp(b)) return Date.parse(b) > Date.parse(a) ? b : a;
  const da = day(a), db = day(b);
  return db > da || (db === da && timestamp(b) && !timestamp(a)) ? b : a;
}

export function articleDates(n, previousModified = [], visibleModified = []) {
  if (!timestamp(n.publishedAt)) return null;
  const published = n.publishedAt;
  const modified = [n.updated, n.upgradedAt, ...previousModified, ...visibleModified].reduce(newer, published);
  return { published, modified };
}

export function publicationDateLabel(value) {
  if (timestamp(value)) {
    return new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "long", timeStyle: "short" }).format(new Date(value)) + " ET";
  }
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "long" }).format(new Date(value + "T12:00:00Z"));
}

export function publicationTime(value) {
  return `<time datetime="${value}">${publicationDateLabel(value)}</time>`;
}

export function syncPublicationByline(h, dates) {
  if (!dates) return h;
  return h.replace(/(<p class="meta">[\s\S]*?<\/p>)/, (byline) =>
    byline.replace(/Published <time datetime="[^"]*">[^<]*<\/time>/, "Published " + publicationTime(dates.published))
      .replace(/Updated <time datetime="[^"]*">[^<]*<\/time>/, "Updated " + publicationTime(dates.modified)));
}
