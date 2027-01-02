# CLAUDE.md

Astro static site, deployed to GitHub Pages as a **project site** at lbds137.github.io/blog/.

- `base: '/blog'`: build every internal link with `url()` from `src/lib.ts`, never a bare `/path`.
- Known exception: the older posts hard-code `/blog/` in their internal links (~9 files). Leave
  them; switch a post to `url()` only when it is already open for another edit.
- `lbds137.github.io` is a separate repo (a Google Cloud project's homepage and legal pages). Never
  change it from here. Consequence: this repo's `public/robots.txt` is inert — crawlers only
  honor robots.txt at the host root, which that repo owns. Sitemap discovery therefore needs
  Search Console (or a root-repo line), not this file.
- Posts live in `src/content/posts/*.md` (schema in `src/content.config.ts`). Every post gets a
  deadname pass before it is committed: the repo is public.
- Stills: put the image in `public/stills/<post-slug>/` and link a phrase to it with a title,
  `[the phrase](/stills/<post-slug>/name.jpg "Caption")`. The plugin, `src/stills.ts`, puts the
  base in front; links already written with `/blog/stills/` work too. The link opens in a lightbox;
  the title is the caption and the image's alt text, so make it describe the picture.
- Node 24, pnpm 10 (`packageManager` pin). `pnpm build` = `astro check && pnpm test && astro build`
  (withastro/action runs it in CI); `pnpm test` = `vitest run`, tests next to the code
  (`src/lib.test.ts`).
- The `@emnapi/runtime` ^1.11.3 devDependency only pins `@astrojs/check`'s optional peer: left to
  pnpm it resolves to 2.0.0-beta.2, which crashes on import, and `astro check` then misreports
  "@astrojs/check and typescript are required". Drop it once `pnpm why @emnapi/runtime` without
  it shows no 2.x under `@astrojs/check`.
- The `retext` and `retext-smartypants` pins (`smartQuotes` in `src/lib.ts`, for front-matter
  text) track the versions Astro's Markdown uses via `remark-smartypants`, so card and meta text
  curl like the post body. On an Astro bump, check `pnpm why retext-smartypants` shows one version.
- Each post's Open Graph card is `og/<id>.png` (`src/pages/og/[id].png.ts`), a stable URL, so
  Facebook keeps its cached copy: after editing a post's title or description, re-scrape the post
  in Facebook's Sharing Debugger (developers.facebook.com/tools/debug).
- The shell's setup mirrors the `lbds137/the-night-house` repo (deploy.yml, CodeQL, Dependabot).
- Open and deferred technical work lives in `backlog/`: `pnpm backlog task list --plain`, new items with
  `pnpm backlog task create`. The repo is public, so tasks are too: no drafts, post plans or anything personal there.

## Edit playback ("Watch this post being written")

A post with `playback: true` in its front matter can play its edit history in place, from
`src/playback/<post id>.json` (`src/player/`, `src/scripts/playback.ts`). The build stops when the
file is missing or doesn't replay.

- The file comes from the edit-playback tool: `history2json.py post --repo … --published POST.md …`,
  then `read --review LIST --code CODE` once the list is read. The tool is a repository of its own,
  `edit-playback`, on the author's machine and not published; its README has the flags.
- **The data file is public the moment it is pushed, on any branch**, and holds every old version
  of the post: cut sentences, link targets, everything.
- The author reads the list the command writes before the file is committed here, not after.
- The deadname pass covers every old version in the file, not only the finished text.
- Then: copy the file in, set the flag, look at the post under `astro dev`, push.
- A published post that is edited gets the edit as one more version in its file, and that day as
  `updated:` in the front matter. `src/content/playback.test.ts` fails while either is missing.
- `/posts/playback-sample/` under `astro dev` is a made-up post for trying the player. It is in no
  build (`src/content/samples/`).
- `src/markdown.ts` holds the Markdown plugins for the posts and the old versions alike: add one there.
