import { LayoutEngine } from './LayoutEngine.js';
import { Layout } from './Layout.js';

/**
 * Lays views out with one of Cytoscape's own layouts, such as fcose, which
 * takes nested boxes into account. The layout runs on a copy of the view in a
 * Cytoscape instance that is never drawn, and only the positions are kept.
 * The notation gives each box's size; a box that lays out its own contents
 * is a single box to the layout, and its rows are placed afterwards.
 */
export class CytoscapeLayoutEngine extends LayoutEngine {
  /** The cytoscape function. @type {Function} */
  #cytoscape;

  /** Decides the size of each box. @type {UmlNotation} */
  #notation;

  /** The Cytoscape layout to run, such as "fcose" or "cose". @type {string} */
  #name;

  /** Extra options for the layout. @type {object} */
  #options;

  /**
   * Create an engine.
   *
   * @param {Function} cytoscape The cytoscape function from the library.
   * @param {UmlNotation} notation Decides the size of each box.
   * @param {string} name The Cytoscape layout to run.
   * @param {object} [options] Options for that layout.
   */
  constructor(cytoscape, notation, name, options = {}) {
    super();
    this.#cytoscape = cytoscape;
    this.#notation = notation;
    this.#name = name;
    this.#options = options;
  }

  /**
   * Lay a view out.
   *
   * @param {View} view The view.
   * @return {Promise<Layout>} Where every box goes.
   */
  async layout(view) {
    const start = performance.now();
    const elements = [];
    const notation = this.#notation;
    const owners = [];
    const add = (node) => {
      const own = notation.ownsLayout(node);
      const leaf = own || node.children.length === 0;
      const { width, height } = leaf ? notation.size(node) : { width: 1, height: 1 };
      elements.push({ group: 'nodes', data: { id: node.id, parent: node.parent?.id, w: width, h: height } });
      if (own) owners.push(node);
      else node.children.forEach(add);
    };
    view.roots.forEach(add);
    const stand = (node) => (node.parent !== null && notation.ownsLayout(node.parent) ? node.parent : node);
    const pairs = new Set();
    for (const e of view.edges) {
      const [a, b] = [stand(e.from).id, stand(e.to).id];
      if (a === b || pairs.has(`${a}\u0000${b}`)) continue;
      pairs.add(`${a}\u0000${b}`);
      elements.push({ group: 'edges', data: { id: e.id, source: a, target: b } });
    }
    const cy = this.#cytoscape({
      headless: true,
      styleEnabled: true,
      elements,
      style: [
        {
          selector: 'node',
          style: { width: 'data(w)', height: 'data(h)' },
        },
        { selector: ':parent', style: { padding: 14 } },
      ],
    });
    try {
      if (elements.length > 0) {
        await new Promise((resolve) => {
          const layout = cy.layout({
            name: this.#name,
            animate: false,
            fit: false,
            randomize: true,
            nodeDimensionsIncludeLabels: false,
            ...this.#options,
          });
          layout.one('layoutstop', resolve);
          layout.run();
        });
      }
      const boxes = new Map();
      cy.nodes().forEach((n) => {
        const b = n.boundingBox({ includeLabels: false, includeOverlays: false });
        if (!n.isParent()) {
          boxes.set(n.id(), { x: b.x1, y: b.y1, width: b.w, height: b.h });
          return;
        }
        // Leave room above a box for its name, and below for its ellipsis;
        // Cytoscape pads every side alike.
        const node = view.node(n.id());
        const pad = notation.padding(node);
        const top = pad.top - 14;
        const bottom = Math.max(0, pad.bottom - 14);
        const width = Math.max(b.w, notation.minWidth(node));
        boxes.set(n.id(), { x: b.x1, y: b.y1 - top, width, height: b.h + top + bottom });
      });
      for (const node of owners)
        for (const [id, box] of notation.placeInside(node, boxes.get(node.id))) boxes.set(id, box);
      return new Layout(boxes, performance.now() - start, new Map(), 'curved');
    } finally {
      cy.destroy();
    }
  }
}
