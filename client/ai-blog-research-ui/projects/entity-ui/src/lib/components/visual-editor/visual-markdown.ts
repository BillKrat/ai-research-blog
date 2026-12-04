import { Editor, Extensions } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import { TableKit } from '@tiptap/extension-table';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';

/**
 * A picture that can be a link (a thumbnail that opens the full picture). The Markdown library puts a link only on text, so the picture
 * carries the address itself and writes the link around itself again.
 */
const LinkedImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      link: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('data-link'),
        renderHTML: (attributes: Record<string, unknown>) => (attributes['link'] ? { 'data-link': attributes['link'] as string } : {}),
      },
    };
  },
  renderMarkdown: (node) => {
    const { src = '', alt = '', title, link } = (node.attrs ?? {}) as { src?: string; alt?: string; title?: string; link?: string };
    const picture = title ? `![${alt ?? ''}](${src} "${title}")` : `![${alt ?? ''}](${src})`;
    return link ? `[${picture}](${link})` : picture;
  },
});

/** The ordinary link, which also hands its address to any picture inside it. */
const LinkKeepingPictures = Link.extend({
  parseMarkdown: (token, helpers) => {
    const content = helpers
      .parseInline(token.tokens ?? [])
      .map((node) => (node.type === 'image' ? { ...node, attrs: { ...node.attrs, link: token['href'] as string } } : node));
    return helpers.applyMark('link', content, { href: token['href'] as string, title: (token['title'] as string) || null });
  },
});

/** What the visual editor is made of. The picture is inline, so that it can sit in a line of text or a table cell with its link. */
export function visualExtensions(): Extensions {
  return [StarterKit.configure({ link: false }), LinkKeepingPictures.configure({ openOnClick: false, autolink: false }), LinkedImage.configure({ inline: true }), TableKit, Markdown];
}
