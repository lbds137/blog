import { type SchemaContext, defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// One Markdown file per post in src/content/posts/. Posts moved from Blogger keep their
// original date and link back to where they first ran.
const schema = ({ image }: SchemaContext) =>
  z.object({
    title: z.string(),
    date: z.coerce.date(),
    // The day the text last changed after it was published, shown beside the date.
    updated: z.coerce.date().optional(),
    originalUrl: z.url().optional(),
    tags: z.array(z.string()).default([]),
    // Both optional, for link previews and search: a one-sentence summary and a preview
    // image path relative to the post's .md file (e.g. ./images/foo.jpg).
    description: z.string().optional(),
    image: image().optional(),
    // "Watch this post being written": needs src/playback/<post id>.json (see CLAUDE.md).
    playback: z.boolean().default(false),
  });

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema,
});

// Made-up posts for looking at a feature under `astro dev`. A build finds none.
const samples = defineCollection({
  loader: import.meta.env.DEV
    ? glob({ pattern: '**/*.md', base: './src/content/samples' })
    : () => [],
  schema,
});

export const collections = { posts, samples };
