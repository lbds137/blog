import remarkBreaks from 'remark-breaks';
import { rehypeFigures } from './figures.ts';
import { rehypeStills } from './stills.ts';

// A project site: GitHub Pages serves this repo at lbds137.github.io/blog/, so every
// internal link goes through import.meta.env.BASE_URL. lbds137.github.io itself is a
// different repo and is never touched from here.
export const base = '/blog';

// The posts' Markdown plugins, shared by astro.config.mjs and the edit playback
// (src/player/data.ts), so an old version renders exactly as the post does.
export const markdown = {
  // The posts came from Blogger through pandoc with no wrapping, so a newline inside a
  // paragraph is a line break the author made (poems, quoted verse).
  remarkPlugins: [remarkBreaks],
  rehypePlugins: [rehypeFigures, [rehypeStills, { base }] as [typeof rehypeStills, { base: string }]],
};
