import { Dom } from './Dom.js';

/**
 * Shows documentation text from the graph. The text uses a light markup any
 * adapter can write: paragraphs separated by blank lines, `inline code` in
 * backticks, and code blocks fenced with ```. Everything else is plain text;
 * nothing in it is read as HTML.
 */
export class DocText {
  /**
   * Turn text into paragraphs and code blocks.
   *
   * @param {string} text The text.
   * @return {HTMLElement[]} The elements, in order.
   */
  static blocks(text) {
    const out = [];
    const parts = text.split(/^```.*$/m);
    parts.forEach((part, i) => {
      if (i % 2 === 1) {
        out.push(Dom.el('pre', { class: 'doc-code' }, Dom.el('code', { text: part.replace(/^\n|\n$/g, '') })));
        return;
      }
      for (const para of part.split(/\n\s*\n/)) {
        const t = para.trim();
        if (t) out.push(Dom.el('p', { class: 'doc-text' }, ...DocText.inline(t)));
      }
    });
    return out;
  }

  /**
   * Turn one line of text into text and inline code.
   *
   * @param {string} text The text.
   * @return {Array<string|HTMLElement>} The pieces, to append in order.
   */
  static inline(text) {
    return text
      .split(/(`[^`]*`)/)
      .filter((p) => p !== '')
      .map((p) => (p.startsWith('`') && p.endsWith('`') && p.length > 1 ? Dom.el('code', { text: p.slice(1, -1) }) : p));
  }
}
