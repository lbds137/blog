// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { base, markdown } from './src/markdown.ts';

export default defineConfig({
  site: 'https://lbds137.github.io',
  base,
  trailingSlash: 'always',
  integrations: [sitemap()],
  image: {
    // Posts embed images at the resolution Blogger exported them at; 'constrained' gives
    // each one a multi-width srcset (the intrinsic width as the desktop slot), so phones
    // download a fraction of the bytes.
    layout: 'constrained',
  },
  markdown,
});
