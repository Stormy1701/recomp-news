# Recomp News

In-game news and announcements for the recomps. You write articles in Pages, export them as Word files and upload them on github.com. GitHub turns them into JSON feeds and hosts them on GitHub Pages, and each game downloads its own feed plus the general one.

```
games.json                  list of games (one feed each)
posts/general/              general feed (shown in every game)
posts/dd2e/                 Destruction Derby 2 Enhanced
posts/gte/                  Gran Turismo Enhanced
scripts/build.mjs           turns posts into feeds
.github/workflows/publish.yml  builds and deploys on every upload, and hourly
```

## Writing a post in Pages

1. Write the article in Pages. **The first line is the headline**; everything after it is the article. Bold, italics, headings, bullet lists and links all carry over.
2. To give the post a banner image, put a picture on the line straight after the headline. Pictures further down stay in the article.
3. **File → Export To → Word…** and save the `.docx`. The file name becomes the post's permanent id, so keep it once the post is live: the games use it to remember which posts a player has read. Re-exporting under the same name updates the post.
4. On github.com, open the repo, go into `posts`, then the folder for the game (or `general`), and choose **Add file → Upload files**. Drag the `.docx` in and click **Commit changes**.

The post is in the games' feeds a minute or two later. Its date is the moment you uploaded it.

To **edit** a post, upload a new export with the same file name; it replaces the old one. To **remove** one, open the file on github.com, click **⋯ → Delete file**, then commit.

### Optional settings

Type any of these as the very first lines of the document, above the headline, one per line:

```
Type: Announcement
Pinned: Yes
Expires: 2027-01-31
Link: https://example.com/release-notes
Version 1.2 is out!          <- headline
```

| Setting | What it does |
| --- | --- |
| `Type:` | `News` (default) or `Announcement` |
| `Pinned:` | `Yes` keeps it at the top of the feed |
| `Date:` | Overrides the upload date. A future date schedules the post: it goes live within the hour after that time. Use `2026-12-24` or `2026-12-24 18:00` (times are UTC). |
| `Expires:` | The post disappears after this date |
| `Link:` | A "Read more" link |
| `Summary:` | Short line for list views. Defaults to the first paragraph. |
| `Draft:` | `Yes` uploads it without publishing it |

If a post can't be used (an empty document, `Pinned: Maybe`, a misspelled date, a folder that isn't a game), GitHub marks the upload with a red ✗ and the **Actions** tab says which file and what's wrong. The live feeds stay as they were until it's fixed.

Plain text exports (**Export To → Plain Text**, `.txt`) work too, with the same rules but no formatting or pictures. Markdown files (`.md`, see `posts/_template.md`) are also accepted.

## Adding a game

Add an entry to `games.json` and create `posts/<id>/`. The `id` is part of the feed URL, so pick it once: lowercase, dashes, e.g. `mm` or `zelda64`.

## Checking what's live

Open `https://<user>.github.io/<repo>/` in a browser: it lists every live post in every feed.

## Preview on your computer (optional)

Needs Node.js. Run `npm install` once, then `npm run build` and open `dist/index.html`, or `npm run preview` to serve it at http://localhost:3000.

## First-time GitHub setup

1. Create a public repo on GitHub and push this folder to its `main` branch.
2. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push any commit (or run the workflow from the Actions tab). The site appears at `https://<user>.github.io/<repo>/`.
4. Put that URL in `games.json` → `site.baseUrl` (only used by local builds; the GitHub build fills it in itself).

GitHub pauses scheduled workflows in repos with no commits for 60 days. Any push turns it back on; until then scheduled posts and expiries wait for the next push.

## Feed format (for the game side)

Feeds are at:

```
https://<user>.github.io/<repo>/feeds/general.json
https://<user>.github.io/<repo>/feeds/<game-id>.json
https://<user>.github.io/<repo>/feeds/index.json    (list of all feeds)
```

```json
{
  "schema": 1,
  "feed": "general",
  "name": "General",
  "generated": "2026-12-07T21:00:00.000Z",
  "items": [
    {
      "id": "general/2026-12-07-welcome",
      "type": "announcement",
      "title": "News is now in-game",
      "date": "2026-12-07T00:00:00.000Z",
      "summary": "Announcements and update notes ...",
      "body": "Markdown text of the article",
      "link": null,
      "image": null,
      "pinned": true,
      "expires": null
    }
  ]
}
```

Notes for the game client:

- Fetch `general.json` and the game's own feed, merge, and sort: pinned first, then newest `date`.
- `id` is stable; store read ids locally for "unread" badges.
- Hide items whose `expires` has passed (the site removes them hourly, but a cached copy may be older).
- `body` is Markdown. Render it, or strip it to plain text if the UI can't.
- Check `schema`: it only changes if the format changes in a way that breaks old clients. New fields may be added at any time; ignore ones you don't know.
- Cache the last good response so the news screen still works offline, and fail silently if the request fails. GitHub Pages caches for about 10 minutes.
- Images are absolute URLs on the same site.
