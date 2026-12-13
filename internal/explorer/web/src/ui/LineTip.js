import { Dom } from './Dom.js';

/**
 * A small note that follows the pointer over a line: what the line says,
 * such as "Canvas calls Shape ×3", how sure it is, and where in the code it
 * happens. It saves clicking a line to find out what it is.
 */
export class LineTip {
  /** How many places to list before saying how many more there are. @type {number} */
  static MAX_SITES = 2;

  /** The note. @type {HTMLElement} */
  #element;

  /** The graph, which names the relation kinds. @type {Graph} */
  #graph;

  /**
   * Create the note, hidden, on the page.
   *
   * @param {Document} doc The page.
   * @param {Graph} graph The graph, which names the relation kinds.
   */
  constructor(doc, graph) {
    this.#graph = graph;
    this.#element = Dom.el('div', { class: 'line-tip', hidden: true, attrs: { role: 'tooltip' } });
    doc.body.append(this.#element);
  }

  /**
   * The lines of the note for a line of the view.
   *
   * @param {Graph} graph The graph, which names the relation kinds.
   * @param {ViewEdge} edge The line.
   * @return {string[]} What it says, how sure it is, and where it happens.
   */
  static describe(graph, edge) {
    const weight = edge.weight > 1 ? ` ×${edge.weight}` : '';
    const lines = [`${edge.from.entity.name} ${graph.relationLabel(edge.kind)} ${edge.to.entity.name}${weight}`];
    if (edge.certainty !== 'exact') lines.push(`certainty: ${edge.certainty}`);
    const sites = edge.relations.flatMap((r) => r.sites);
    const places = sites.slice(0, LineTip.MAX_SITES).map((s) => `${s.file}:${s.line}`);
    if (sites.length > places.length) places.push(`and ${sites.length - places.length} more`);
    if (places.length) lines.push(places.join(', '));
    return lines;
  }

  /**
   * Show the note for a line beside the pointer.
   *
   * @param {?ViewEdge} edge The line, or null to hide the note.
   * @param {number} x The pointer's position across the window.
   * @param {number} y The pointer's position down the window.
   */
  show(edge, x, y) {
    if (edge === null) return this.hide();
    const el = this.#element;
    Dom.clear(el);
    const [head, ...rest] = LineTip.describe(this.#graph, edge);
    el.append(Dom.el('strong', { text: head }), ...rest.map((t) => Dom.el('div', { class: 'muted', text: t })));
    el.hidden = false;
    const box = el.getBoundingClientRect();
    const left = Math.min(x + 14, window.innerWidth - box.width - 8);
    const top = y + 16 + box.height > window.innerHeight ? y - box.height - 10 : y + 16;
    el.style.left = `${Math.max(4, left)}px`;
    el.style.top = `${Math.max(4, top)}px`;
  }

  /**
   * Hide the note.
   */
  hide() {
    this.#element.hidden = true;
  }
}
