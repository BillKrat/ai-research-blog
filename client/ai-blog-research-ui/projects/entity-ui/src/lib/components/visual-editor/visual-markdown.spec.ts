import { Editor } from '@tiptap/core';
import { visualExtensions } from './visual-markdown';
import { visualEditorKeeps } from './visual-keeps';

function rewrite(markdown: string): string {
  const editor = new Editor({ element: document.createElement('div'), extensions: visualExtensions(), content: markdown, contentType: 'markdown' });
  const out = editor.getMarkdown();
  editor.destroy();
  return out;
}

describe('what the visual editor can keep', () => {
  it('keeps a picture that is a link', () => {
    expect(rewrite('[![thumb](/media/small.jpg)](/media/full.jpg)')).toContain('[![thumb](/media/small.jpg)](/media/full.jpg)');
  });

  it('keeps a linked picture inside a table cell', () => {
    const out = rewrite('| scan | when |\n|---|---|\n| [![front](/media/s.jpg)](/media/f.jpg) | 1988 |\n');

    expect(out).toContain('/media/f.jpg');
    expect(out).toContain('/media/s.jpg');
  });

  it('keeps a lone picture', () => {
    expect(rewrite('![alone](/media/a.png)')).toContain('![alone](/media/a.png)');
  });

  it('accepts ordinary Markdown, with links, pictures and tables', () => {
    expect(visualEditorKeeps('# Title\n\n[home](/page/a) and **bold**\n\n![p](/media/a.png)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n')).toBe(true);
    expect(visualEditorKeeps('')).toBe(true);
  });

  it('refuses text with raw HTML, which it would rewrite or drop', () => {
    expect(visualEditorKeeps('<table border="0"><tbody><tr><td>x</td></tr></tbody></table>')).toBe(false);
    expect(visualEditorKeeps('some <span style="color: red">red</span> words')).toBe(false);
    expect(visualEditorKeeps('<!-- a note -->\n\ntext')).toBe(false);
  });

  it('does not mistake code, an address in angle brackets, or a line break for raw HTML', () => {
    expect(visualEditorKeeps('```html\n<table></table>\n```\n')).toBe(true);
    expect(visualEditorKeeps('use `<div>` here')).toBe(true);
    expect(visualEditorKeeps('see <https://example.com/x> or a < b > c')).toBe(true);
    expect(visualEditorKeeps('| a |\n|---|\n| one<br>two |\n')).toBe(true);
  });

  it('refuses footnotes, which it would rewrite', () => {
    expect(visualEditorKeeps('A claim.[^1]\n\n[^1]: The source.')).toBe(false);
  });

  it('keeps the link of a picture that is also formatted', () => {
    expect(rewrite('[**![t](/media/s.jpg)**](/media/f.jpg)')).toContain('(/media/f.jpg)');
  });

  it('still accepts what it wrote itself, so a page edited visually opens visually again', () => {
    const own = rewrite('[![t](/media/s.jpg)](/media/f.jpg)\n\n| a | b |\n|---|---|\n| [x](/page/x) | 2 |\n');

    expect(visualEditorKeeps(own)).toBe(true);
  });
});
