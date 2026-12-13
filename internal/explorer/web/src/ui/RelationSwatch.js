import { RelationStyle } from '../render/RelationStyle.js';

/**
 * A small picture of how a relation kind's line is drawn: its colour, its
 * dashes and its UML line ends. It follows the page's theme.
 */
export class RelationSwatch {
  /**
   * Make the picture of a relation kind's line.
   *
   * @param {Graph} graph The graph, which knows each kind's category.
   * @param {string} kind The relation kind.
   * @return {HTMLElement} The picture, hidden from screen readers.
   */
  static of(graph, kind) {
    const style = RelationStyle.of(kind, graph.relationCategory(kind));
    const span = document.createElement('span');
    span.className = 'swatch rel';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = RelationStyle.swatch(style, `var(${style.colour})`);
    return span;
  }

  /**
   * Make a small picture of a UML box, for the legend.
   *
   * @param {string} shape "class", "package" or "item".
   * @return {HTMLElement} The picture, hidden from screen readers.
   */
  static box(shape) {
    const stroke = 'stroke:var(--box-border);stroke-width:1';
    const fill = (v) => `fill:var(${v})`;
    const svg = {
      class:
        `<rect x="6.5" y="0.5" width="27" height="27" style="${fill('--node-type')};${stroke}"/>` +
        `<line x1="6.5" x2="33.5" y1="9.5" y2="9.5" style="${stroke}"/>` +
        `<line x1="6.5" x2="33.5" y1="17.5" y2="17.5" style="${stroke}"/>`,
      package:
        `<rect x="4.5" y="4.5" width="13" height="5" style="${fill('--node-scope')};${stroke}"/>` +
        `<rect x="4.5" y="9.5" width="31" height="17" style="${fill('--node-scope')};${stroke}"/>`,
      item: `<rect x="2.5" y="7.5" width="35" height="13" rx="4" style="${fill('--node-callable')};${stroke}"/>`,
    }[shape];
    const span = document.createElement('span');
    span.className = 'swatch uml';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="28" viewBox="0 0 40 28">${svg}</svg>`;
    return span;
  }
}
