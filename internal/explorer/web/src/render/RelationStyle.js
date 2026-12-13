/**
 * How each relation kind's line looks, after UML where UML has a notation:
 * a hollow triangle for inheritance, a filled diamond at the owner for
 * composition (owns), a hollow one for aggregation (borrows), and dashed
 * open arrows for dependencies such as uses-type and creates. Every kind
 * differs from the others in colour, line style or line ends, so lines of
 * several kinds between the same boxes can be told apart.
 *
 * Colours are CSS variables named --rel-KIND; a kind the table does not know
 * takes its category's colour, --edge-CATEGORY, and a plain arrow.
 */
export class RelationStyle {
  /**
   * A line's look. colour is a CSS variable name; line is "solid", "dashed"
   * or "dotted"; the ends are Cytoscape arrow shapes ("none", "triangle",
   * "chevron", "diamond", "triangle-backcurve") and fills ("filled" or
   * "hollow").
   *
   * @typedef {{colour: string, line: string, source: string, sourceFill: string, target: string, targetFill: string}} LineStyle
   */

  /** The kinds with a style of their own. @type {Object<string, Array<string>>} */
  static #TABLE = {
    // kind:        [line, source end, its fill, target end, its fill]
    inherits: ['solid', 'none', 'filled', 'triangle', 'hollow'],
    instantiates: ['dashed', 'none', 'filled', 'triangle', 'hollow'],
    'uses-type': ['dashed', 'none', 'filled', 'chevron', 'filled'],
    includes: ['dotted', 'none', 'filled', 'chevron', 'filled'],
    calls: ['solid', 'none', 'filled', 'chevron', 'filled'],
    throws: ['dashed', 'none', 'filled', 'triangle', 'filled'],
    reads: ['dotted', 'none', 'filled', 'chevron', 'filled'],
    writes: ['solid', 'none', 'filled', 'triangle', 'filled'],
    owns: ['solid', 'diamond', 'filled', 'none', 'filled'],
    borrows: ['dashed', 'diamond', 'hollow', 'chevron', 'filled'],
    creates: ['dashed', 'none', 'filled', 'chevron', 'filled'],
    transfers: ['solid', 'none', 'filled', 'triangle-backcurve', 'filled'],
  };

  /**
   * The kinds with a style of their own.
   *
   * @return {string[]} The kinds.
   */
  static get kinds() {
    return Object.keys(RelationStyle.#TABLE);
  }

  /**
   * The style of a relation kind's line.
   *
   * @param {string} kind The relation kind.
   * @param {string} category The kind's category, for kinds the table does
   * not know.
   * @return {LineStyle} The style.
   */
  static of(kind, category) {
    const row = RelationStyle.#TABLE[kind];
    if (!row) {
      return {
        colour: `--edge-${category}`,
        line: 'solid',
        source: 'none',
        sourceFill: 'filled',
        target: 'triangle',
        targetFill: 'filled',
      };
    }
    const [line, source, sourceFill, target, targetFill] = row;
    return { colour: `--rel-${kind}`, line, source, sourceFill, target, targetFill };
  }

  /**
   * A small SVG picture of a line in a style, for legends and lists. The
   * colour goes into style attributes, so a CSS variable such as
   * "var(--rel-calls)" follows the page's theme.
   *
   * @param {LineStyle} style The style.
   * @param {string} colour Any CSS colour, including var(...).
   * @return {string} The SVG markup, 40 by 12 pixels.
   */
  static swatch(style, colour) {
    const dash = { dashed: 'stroke-dasharray:5 3;', dotted: 'stroke-dasharray:1.5 2.5;' }[style.line] ?? '';
    const end = (shape, fill, x, dir) => {
      const s = `style="stroke:${colour};stroke-width:1.2;fill:${fill === 'hollow' ? 'none' : colour}"`;
      const p = (pts) => pts.map(([px, py]) => `${x + dir * px},${6 + py}`).join(' ');
      switch (shape) {
        case 'triangle':
          return `<polygon points="${p([[0, 0], [-8, -4.5], [-8, 4.5]])}" ${s}/>`;
        case 'triangle-backcurve':
          return `<polygon points="${p([[0, 0], [-8, -4.5], [-5, 0], [-8, 4.5]])}" ${s}/>`;
        case 'chevron':
          return `<polyline points="${p([[-7, -4], [0, 0], [-7, 4]])}" style="stroke:${colour};stroke-width:1.4;fill:none"/>`;
        case 'diamond':
          return `<polygon points="${p([[0, 0], [-6, -4], [-12, 0], [-6, 4]])}" ${s}/>`;
        default:
          return '';
      }
    };
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="12" viewBox="0 0 40 12" aria-hidden="true">' +
      `<line x1="2" y1="6" x2="38" y2="6" style="stroke:${colour};stroke-width:1.6;${dash}"/>` +
      end(style.source, style.sourceFill, 2, -1) +
      end(style.target, style.targetFill, 38, 1) +
      '</svg>'
    );
  }
}
