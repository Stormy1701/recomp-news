// Builds the JSON news feeds from the posts in /posts.
// Run with `npm run build` (after `npm install`). Output goes to /dist.
//
//   posts/general/*         -> dist/feeds/general.json
//   posts/<game-id>/*       -> dist/feeds/<game-id>.json
//   (every feed)            -> dist/feeds/index.json
//
// A post can be:
//   .docx  Word file (Pages: File > Export To > Word)
//   .txt   plain text (Pages: File > Export To > Plain Text)
//   .md    Markdown with a --- header block
//
// The build fails with a clear message if a post is malformed, so a bad
// post never reaches the games.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import mammoth from "mammoth";
import TurndownService from "turndown";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSTS_DIR = path.join(ROOT, "posts");
const OUT_DIR = path.join(ROOT, "dist");
const SCHEMA_VERSION = 1;
const MAX_ITEMS_PER_FEED = 50;
const POST_EXTENSIONS = [".docx", ".txt", ".md"];
const TYPES = ["news", "announcement"];
const KNOWN_KEYS = ["title", "date", "type", "summary", "pinned", "expires", "link", "image", "draft"];
const YES = ["true", "yes", "y", "on"];
const NO = ["false", "no", "n", "off"];

const config = JSON.parse(fs.readFileSync(path.join(ROOT, "games.json"), "utf8"));
const baseUrl = (process.env.SITE_BASE_URL || config.site.baseUrl).replace(/\/+$/, "");
const now = new Date();
const errors = [];
const turndown = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", emDelimiter: "*", codeBlockStyle: "fenced" });

const feeds = [
  { id: "general", name: "General" },
  ...config.games.map((g) => ({ id: g.id, name: g.name })),
];

// Catch folders that don't match a configured game (typos would silently drop posts).
if (fs.existsSync(POSTS_DIR)) {
  for (const entry of fs.readdirSync(POSTS_DIR, { withFileTypes: true })) {
    if (entry.isDirectory() && !feeds.some((f) => f.id === entry.name)) {
      errors.push(`posts/${entry.name}/ is not "general" or a game id in games.json`);
    }
  }
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT_DIR, "feeds"), { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, ".nojekyll"), "");

const built = [];
for (const feed of feeds) built.push(await buildFeed(feed));

if (errors.length) {
  console.error(`\nBuild failed with ${errors.length} problem(s):\n`);
  for (const e of errors) console.error("  - " + e);
  console.error("");
  process.exit(1);
}

for (const feed of built) {
  writeJson(`feeds/${feed.feed}.json`, feed);
  console.log(`feeds/${feed.feed}.json  (${feed.items.length} item${feed.items.length === 1 ? "" : "s"})`);
}
writeJson("feeds/index.json", {
  schema: SCHEMA_VERSION,
  generated: now.toISOString(),
  feeds: built.map((f) => ({ id: f.feed, name: f.name, url: `${baseUrl}/feeds/${f.feed}.json` })),
});
fs.writeFileSync(path.join(OUT_DIR, "index.html"), renderHtml(built));
console.log("index.html\nDone.");

// ---------------------------------------------------------------------------

async function buildFeed(feed) {
  const dir = path.join(POSTS_DIR, feed.id);
  const items = [];
  const seen = new Map();
  if (fs.existsSync(dir)) {
    copyMedia(dir, feed.id);
    const files = fs.readdirSync(dir)
      .filter((f) => POST_EXTENSIONS.includes(path.extname(f).toLowerCase()))
      .filter((f) => !f.startsWith("_") && !f.startsWith(".") && !f.startsWith("~$"))
      .sort();
    for (const file of files) {
      const slug = slugify(path.basename(file, path.extname(file)));
      if (seen.has(slug)) {
        errors.push(`posts/${feed.id}: "${file}" and "${seen.get(slug)}" have the same name; rename one`);
        continue;
      }
      seen.set(slug, file);
      const item = await parsePost(path.join(dir, file), feed.id, slug);
      if (item) items.push(item);
    }
  }
  items.sort((a, b) => (b.pinned - a.pinned) || b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  return {
    schema: SCHEMA_VERSION,
    feed: feed.id,
    name: feed.name,
    generated: now.toISOString(),
    items: items.slice(0, MAX_ITEMS_PER_FEED),
  };
}

async function parsePost(file, feedId, slug) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const fail = (msg) => { errors.push(`${rel}: ${msg}`); return null; };
  const ext = path.extname(file).toLowerCase();

  let post;
  try {
    post = ext === ".md" ? readMarkdownPost(file) : await readDocumentPost(file, ext, feedId, slug);
  } catch (e) {
    return fail(`could not be read (${e.message})`);
  }
  if (post.error) return fail(post.error);
  const { meta, body } = post;

  if (!meta.title) {
    return fail(ext === ".md" ? 'missing "title"' : "the document is empty (the first line should be the headline)");
  }
  const fileDate = slug.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  let date;
  if (meta.date || fileDate) {
    date = parseDate(meta.date || fileDate);
    if (!date) return fail(`"Date" should look like 2026-12-08 or 2026-12-08 18:00 (UTC), got "${meta.date}"`);
  } else {
    date = firstPublished(file);
  }
  const type = (meta.type || "news").toLowerCase();
  if (!TYPES.includes(type)) return fail(`"Type" must be News or Announcement, got "${meta.type}"`);
  let expires = null;
  if (meta.expires) {
    expires = parseDate(meta.expires);
    if (!expires) return fail(`"Expires" should look like 2026-12-08 or 2026-12-08 18:00 (UTC), got "${meta.expires}"`);
  }
  const flags = {};
  for (const key of ["pinned", "draft"]) {
    const v = meta[key]?.toLowerCase();
    if (v !== undefined && !YES.includes(v) && !NO.includes(v)) return fail(`"${key[0].toUpperCase() + key.slice(1)}" must be Yes or No, got "${meta[key]}"`);
    flags[key] = YES.includes(v);
  }

  // Validation passed. Now decide whether it's live.
  if (flags.draft) return null;
  if (date > now) return null; // scheduled: appears on the first build after this time
  if (expires && expires <= now) return null;

  let image = post.image || null;
  if (meta.image) image = resolveMedia(meta.image, feedId, rel);
  return {
    id: `${feedId}/${slug}`,
    type,
    title: meta.title,
    date: date.toISOString(),
    summary: meta.summary || firstParagraph(body),
    body,
    link: meta.link || null,
    image,
    pinned: flags.pinned,
    expires: expires ? expires.toISOString() : null,
  };
}

// .md: header block between --- lines, then the Markdown body.
function readMarkdownPost(file) {
  const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { error: "missing the --- header block at the top" };
  const meta = {};
  for (const [i, line] of m[1].split("\n").entries()) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const kv = line.match(/^([A-Za-z_]+)\s*:\s*(.*)$/);
    if (!kv) return { error: `header line ${i + 1} should look like "key: value"` };
    const key = kv[1].toLowerCase();
    if (!KNOWN_KEYS.includes(key)) return { error: `unknown header "${kv[1]}" (allowed: ${KNOWN_KEYS.join(", ")})` };
    meta[key] = parseValue(kv[2]);
  }
  return { meta, body: m[2].trim() };
}

// .docx / .txt, written in Pages or any word processor:
//
//   Type: Announcement        <- optional settings lines, one per line
//   Pinned: Yes
//   Version 1.2 is out        <- first other line = headline
//   [picture]                 <- optional: a picture right under the headline = banner image
//   The article...            <- everything else = body
async function readDocumentPost(file, ext, feedId, slug) {
  let markdown;
  const images = [];
  if (ext === ".txt") {
    markdown = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  } else {
    const { value: html } = await mammoth.convertToHtml({ path: file }, {
      styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"],
      convertImage: mammoth.images.imgElement(async (img) => {
        const ext = (img.contentType.split("/")[1] || "png").replace("jpeg", "jpg").replace("svg+xml", "svg");
        const name = `${slug}-${images.length + 1}.${ext}`;
        const dest = path.join(OUT_DIR, "media", feedId, name);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, await img.readAsBuffer());
        const url = `${baseUrl}/media/${feedId}/${name}`;
        images.push(url);
        return { src: url };
      }),
    });
    markdown = turndown.turndown(html).replace(/^(\s*)-\s{2,}/gm, "$1- ");
  }

  const lines = markdown.split("\n");
  const meta = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const line = plain(lines[i]);
    if (!line) continue;
    const kv = line.match(/^([A-Za-z]+)\s*:\s*(.*)$/);
    if (!kv || !KNOWN_KEYS.includes(kv[1].toLowerCase()) || kv[1].toLowerCase() === "title") break;
    meta[kv[1].toLowerCase()] = kv[2].trim();
  }
  // Headline: the first non-setting line.
  meta.title = plain(lines[i] || "");
  let rest = lines.slice(i + 1).join("\n").trim();

  // A picture straight after the headline becomes the banner.
  let image = null;
  const banner = rest.match(/^!\[[^\]]*\]\(([^)\s]+)[^)]*\)\s*/);
  if (banner) {
    image = banner[1];
    rest = rest.slice(banner[0].length).trim();
  }
  return { meta, body: rest, image };
}

// Markdown line -> plain text (for headlines and settings).
function plain(s) {
  return s
    .replace(/^#+\s*/, "")
    .replace(/\[([^\]]*)\]\(([^)]*)\)/g, (_, text, url) => (text === url || /^https?:/.test(text) ? url : text))
    .replace(/\\([\\`*_{}\[\]()#+\-.!>|~])/g, "$1")
    .replace(/(\*\*|__|\*|_)(.+?)\1/g, "$2")
    .replace(/\u00a0/g, " ")
    .trim();
}

// When a post has no date, use when it was first committed (= uploaded to
// GitHub). Outside git (local preview of a new file) use the file's time.
function firstPublished(file) {
  try {
    const out = execFileSync("git", ["log", "--follow", "--diff-filter=A", "--format=%aI", "--", file], {
      cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const added = out.split("\n").pop();
    if (added) return new Date(added);
  } catch {}
  return fs.statSync(file).mtime;
}

// 2026-12-08 / 2026-12-08 18:00 are read as UTC. Other forms ("8 December
// 2026") are accepted as long as they contain a 4-digit year.
function parseDate(s) {
  const m = s.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (m) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)));
    return isNaN(d) ? null : d;
  }
  if (!/\b\d{4}\b/.test(s)) return null;
  const d = new Date(s + (/\d:\d\d/.test(s) ? " UTC" : " 00:00 UTC"));
  return isNaN(d) ? null : d;
}

// "quoted values" are taken as-is; otherwise a trailing "  # comment" is dropped.
function parseValue(v) {
  v = v.trim();
  const quoted = v.match(/^(["'])(.*)\1(\s+#.*)?$/);
  if (quoted) return quoted[2];
  return v.replace(/\s+#.*$/, "").trim();
}

// "Version 1.2 is out!" -> "version-1-2-is-out"
function slugify(name) {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "post";
}

function firstParagraph(body) {
  const para = body.split(/\n\s*\n/).find((p) => p.trim() && !p.trim().startsWith("#") && !p.trim().startsWith("![")) || "";
  const text = plain(para.replace(/!\[[^\]]*\]\([^)]*\)/g, "")).replace(/[*_`>]/g, "").replace(/\s+/g, " ").trim();
  return text.length > 200 ? text.slice(0, 197).trimEnd() + "..." : text;
}

// Image files next to the posts (e.g. posts/general/images/banner.png) are
// published under /media/<feed>/..., so feeds can carry absolute URLs.
function copyMedia(dir, feedId) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || entry.name.startsWith(".")) continue;
    if (POST_EXTENSIONS.includes(path.extname(entry.name).toLowerCase())) continue;
    const src = path.join(entry.parentPath ?? entry.path, entry.name);
    const dest = path.join(OUT_DIR, "media", feedId, path.relative(dir, src));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function resolveMedia(ref, feedId, rel) {
  if (/^https?:\/\//.test(ref)) return ref;
  if (!fs.existsSync(path.join(POSTS_DIR, feedId, ref))) errors.push(`${rel}: image "${ref}" not found in posts/${feedId}/`);
  return `${baseUrl}/media/${feedId}/${ref.replace(/^\.?\//, "")}`;
}

function writeJson(rel, data) {
  fs.writeFileSync(path.join(OUT_DIR, rel), JSON.stringify(data, null, 2) + "\n");
}

// A plain page so you (or players) can check what's live in a browser.
function renderHtml(feeds) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const bodyHtml = (body) => body.split(/\n\s*\n/).map((p) => {
    const img = p.trim().match(/^!\[[^\]]*\]\(([^)\s]+)[^)]*\)$/);
    return img ? `<img src="${esc(img[1])}" alt="">` : `<p>${esc(p)}</p>`;
  }).join("");
  const sections = feeds.map((f) => `
    <section>
      <h2>${esc(f.name)} <a class="raw" href="feeds/${esc(f.feed)}.json">JSON</a></h2>
      ${f.items.length ? f.items.map((i) => `
        <article>
          <div class="meta"><span class="tag ${i.type}">${i.type}</span>${i.pinned ? '<span class="tag pin">pinned</span>' : ""}
            <time>${i.date.slice(0, 10)}</time></div>
          <h3>${i.link ? `<a href="${esc(i.link)}">${esc(i.title)}</a>` : esc(i.title)}</h3>
          ${i.image ? `<img src="${esc(i.image)}" alt="">` : ""}
          <div class="body">${bodyHtml(i.body)}</div>
        </article>`).join("") : '<p class="empty">No posts yet.</p>'}
    </section>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(config.site.title)}</title>
<style>
  :root { color-scheme: light dark; --fg:#1b1b1f; --muted:#6b6b75; --line:#e3e3e8; --bg:#fafafa; --card:#fff; --accent:#3b5bdb; }
  @media (prefers-color-scheme: dark) { :root { --fg:#ececf1; --muted:#9a9aa6; --line:#2c2c33; --bg:#141418; --card:#1c1c22; --accent:#8ea2ff; } }
  body { margin:0; background:var(--bg); color:var(--fg); font:16px/1.55 system-ui, sans-serif; }
  main { max-width:760px; margin:0 auto; padding:32px 16px 64px; }
  h1 { margin:0 0 4px; } .sub { color:var(--muted); margin:0 0 32px; }
  h2 { border-bottom:1px solid var(--line); padding-bottom:6px; margin-top:40px; display:flex; align-items:baseline; gap:12px; }
  .raw { font-size:13px; font-weight:500; color:var(--accent); }
  article { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px 18px; margin:14px 0; }
  article h3 { margin:6px 0 8px; } article img { max-width:100%; border-radius:6px; margin:6px 0; }
  .meta { display:flex; gap:8px; align-items:center; font-size:13px; color:var(--muted); }
  .tag { text-transform:uppercase; font-size:11px; font-weight:600; letter-spacing:.04em; padding:2px 7px; border-radius:99px; border:1px solid var(--line); }
  .tag.announcement { color:var(--accent); border-color:currentColor; }
  .body p { margin:8px 0; white-space:pre-wrap; } .empty { color:var(--muted); }
  a { color:var(--accent); }
</style></head>
<body><main>
  <h1>${esc(config.site.title)}</h1>
  <p class="sub">Updated ${now.toISOString().slice(0, 16).replace("T", " ")} UTC · <a href="feeds/index.json">feed index</a></p>
  ${sections}
</main></body></html>
`;
}
