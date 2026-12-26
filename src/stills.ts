import type { Element, Root } from 'hast';
import { visit } from 'unist-util-visit';

const IMAGE = /\.(?:avif|gif|jpe?g|png|webp)$/i;

// The part of the Markdown pipeline's VFile this plugin writes to.
type File = { data: { astro?: { frontmatter?: Record<string, unknown> } } };

// A link to an image under public/stills/ opens in the lightbox, the title its caption:
// `[her head turns](/stills/<post>/name.jpg "caption")`. The site's base goes in front of the
// address here; a link that already has it works the same. Without JavaScript it stays an
// ordinary link to the file. `frontmatter.hasStills` tells the post page to load the lightbox.
export function rehypeStills({ base }: { base: string }) {
  const root = base.replace(/\/$/, '');
  return (tree: Root, file: File) => {
    visit(tree, 'element', (node: Element) => {
      if (node.tagName !== 'a') return;
      const { href: written, title, className } = node.properties;
      if (typeof written !== 'string') return;
      const href = written.startsWith('/stills/') ? root + written : written;
      if (!href.startsWith(`${root}/stills/`) || !IMAGE.test(href)) return;
      // A `..` (or its %2e spelling), query or fragment changes the parsed path.
      if (new URL(href, 'https://x.invalid').pathname !== href) return;
      node.properties.href = href;
      node.properties.className = [...(Array.isArray(className) ? className : []), 'still'];
      node.properties.dataStill = '';
      if (typeof title === 'string' && title) node.properties.dataCaption = title;
      delete node.properties.title;
      const astro = (file.data.astro ??= {});
      (astro.frontmatter ??= {}).hasStills = true;
    });
  };
}
