/**
 * Paints a box's figure as an SVG image of exactly the box's size, for the
 * renderer to show as the box's background. Colours come from a palette read
 * from the page's theme, so the same figure paints light or dark.
 */
export class BoxPainter {
  /**
   * The colours: text, quiet text, outlines, the tones of flags (warn and
   * accent), and the fill of each core class of entity kind.
   *
   * @typedef {{ink: string, muted: string, border: string, warn: ?string, accent: ?string, fills: Object<string, string>}} Palette
   */

  /** How opaque the fill of a box drawn around other boxes is. @type {number} */
  static OPEN_FILL_OPACITY = 0.55;

  /** Images already painted, by their SVG text. @type {Map<string, string>} */
  #cache = new Map();

  /**
   * Paint a figure.
   *
   * @param {Figure} figure What to draw.
   * @param {number} width The box's width in pixels.
   * @param {number} height The box's height in pixels.
   * @param {Palette} palette The colours.
   * @return {string} A data URL of the SVG image.
   */
  paint(figure, width, height, palette) {
    const svg = this.svg(figure, width, height, palette);
    let url = this.#cache.get(svg);
    if (url === undefined) {
      url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      if (this.#cache.size > 4000) this.#cache.clear();
      this.#cache.set(svg, url);
    }
    return url;
  }

  /**
   * The SVG text of a figure.
   *
   * @param {Figure} figure What to draw.
   * @param {number} width The box's width in pixels.
   * @param {number} height The box's height in pixels.
   * @param {Palette} palette The colours.
   * @return {string} The SVG document.
   */
  svg(figure, width, height, palette) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const fill = palette.fills[figure.fill] ?? palette.fills.other;
    const body = `fill="${fill}" fill-opacity="${figure.open ? BoxPainter.OPEN_FILL_OPACITY : 1}" stroke="${palette.border}"`;
    const parts = [];
    switch (figure.shape) {
      case 'package': {
        const t = figure.tab;
        parts.push(`<rect x="0.5" y="0.5" width="${t.width}" height="${t.height + 1}" ${body}/>`);
        parts.push(`<rect x="0.5" y="${t.height + 0.5}" width="${w - 1}" height="${h - t.height - 1}" ${body}/>`);
        break;
      }
      case 'row':
        break;
      default:
        parts.push(
          `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="${figure.rounded ? 6 : 1}" ${body}/>`,
        );
    }
    for (const y of figure.rules)
      parts.push(`<line x1="0.5" x2="${w - 0.5}" y1="${y + 0.5}" y2="${y + 0.5}" stroke="${palette.border}"/>`);
    for (const t of figure.texts) parts.push(this.#text(t, palette));
    if (figure.mark) parts.push(this.#mark(figure.mark, palette));
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${parts.join('')}</svg>`;
  }

  /**
   * The inside view's mark: a small magnifying glass.
   *
   * @param {{x: number, y: number, size: number}} m Where it goes and how big it is.
   * @param {Palette} palette The colours.
   * @return {string} The elements.
   */
  #mark(m, palette) {
    const r = m.size * 0.32;
    const c = { x: m.x + r + 1, y: m.y + r + 1 };
    const stroke = `stroke="${palette.muted}" stroke-width="1.5" fill="none" stroke-linecap="round"`;
    return (
      `<circle cx="${c.x}" cy="${c.y}" r="${r}" ${stroke}/>` +
      `<line x1="${c.x + r * 0.7}" y1="${c.y + r * 0.7}" x2="${m.x + m.size - 0.5}" y2="${m.y + m.size - 0.5}" ${stroke}/>`
    );
  }

  /**
   * The SVG element of a line of text.
   *
   * @param {FigureText} t The text.
   * @param {Palette} palette The colours.
   * @return {string} The element.
   */
  #text(t, palette) {
    const attrs = [
      `x="${t.x}"`,
      `y="${t.y}"`,
      `text-anchor="${t.anchor}"`,
      'dominant-baseline="central"',
      'font-family="system-ui, sans-serif"',
      `font-size="${t.size}"`,
      `fill="${t.tone ? (palette[t.tone] ?? palette.ink) : t.muted ? palette.muted : palette.ink}"`,
    ];
    if (t.bold) attrs.push('font-weight="600"');
    if (t.italic) attrs.push('font-style="italic"');
    if (t.underline) attrs.push('text-decoration="underline"');
    return `<text ${attrs.join(' ')}>${BoxPainter.escape(t.text)}</text>`;
  }

  /**
   * Escape text for XML.
   *
   * @param {string} text The text.
   * @return {string} The text with &, < and > escaped.
   */
  static escape(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}
