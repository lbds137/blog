import { getCollection } from 'astro:content';

// Every post that gets a page: the site's posts and, under `astro dev` only, the made-up
// samples. The index, the feed and the preview cards ask for the posts alone.
export async function pagePosts() {
  const posts = await getCollection('posts');
  return import.meta.env.DEV ? [...posts, ...(await getCollection('samples'))] : posts;
}

export const histories = import.meta.glob('../playback/*.json', { import: 'default' });
