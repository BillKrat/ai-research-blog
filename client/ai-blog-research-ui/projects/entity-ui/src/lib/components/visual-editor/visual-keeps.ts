// Kept free of the editor library on purpose: the form asks this before the editor (loaded on demand) is needed.

/** Code is shown as written, so HTML inside it is not raw HTML. */
const CODE = /(```|~~~)[\s\S]*?\1|`[^`\n]*`/g;

/** A tag or a comment. A line break is left out: the editor writes it itself inside table cells. An address in angle brackets is not a tag. */
const RAW_HTML = /<!--|<\/?(?!br\s*\/?>)[a-z][a-z0-9-]*(\s[^<>]*)?\/?>/i;

const FOOTNOTE = /\[\^[^\]\s]+\]/;

/**
 * True when the visual editor can hold this Markdown without losing anything that matters. It keeps its own model of a document and
 * writes the whole text again on the first change, so raw HTML and footnotes would be rewritten or lost.
 */
export function visualEditorKeeps(markdown: string): boolean {
  const text = markdown.replace(CODE, '');
  return !RAW_HTML.test(text) && !FOOTNOTE.test(text);
}
