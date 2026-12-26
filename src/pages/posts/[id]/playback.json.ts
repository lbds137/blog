import type { APIContext } from 'astro';
import { buildPlayback, historyOf, renderPost } from '../../../player/data';
import { histories, pagePosts } from '../../../player/posts';

type Post = Awaited<ReturnType<typeof pagePosts>>[number];

export async function getStaticPaths() {
  const posts = await pagePosts();
  return posts
    .filter((post) => post.data.playback)
    .map((post) => ({ params: { id: post.id }, props: { post } }));
}

// What the player fetches when the reader presses its button: every version, rendered.
export async function GET({ props }: APIContext<{ post: Post }>) {
  const { id, body = '', rendered } = props.post;
  // The old versions must come out as the post did. Images differ: see renderPost.
  const bare = (html = '') => html.replace(/<img[^>]*>/g, '<img>');
  if (bare(await renderPost(body)) !== bare(rendered?.html)) {
    throw new Error('src/markdown.ts no longer renders a post the way astro.config.mjs does.');
  }
  const history = await historyOf(id, histories);
  return Response.json(await buildPlayback(id, body, history));
}
