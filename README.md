# blog

The source of a personal blog of essays: <https://lbds137.github.io/blog/>.

It is an [Astro](https://astro.build) site. Each post is one Markdown file in
`src/content/posts/`; the fields a post can have are in `src/content.config.ts`. Some posts
can be watched being written: their edit history is in `src/playback/`, and the player is in
`src/player/`.

## Run it

You need Node.js 24 or later and pnpm 10.

```sh
pnpm install
pnpm dev
```

`pnpm build` checks the types, runs the tests and builds the site. Pushes to `main` are
published by `.github/workflows/deploy.yml`.

## What you may reuse

The code is MIT-licensed (`LICENSE`). The writing is not: the posts, their images and their
edit histories (`src/content/posts/`, `src/playback/`) are © 2013-2026 Vladlena Costescu, all
rights reserved. The film stills in `public/stills/` belong to their owners.
