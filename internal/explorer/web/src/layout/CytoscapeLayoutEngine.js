import { LayoutEngine } from './LayoutEngine.js';
import { Layout } from './Layout.js';

/**
 * Lays views out with one of Cytoscape's own layouts, such as fcose, which
 * takes nested boxes into account. The layout runs on a copy of the view in a
 * Cytoscape instance that is never drawn, and only the positions are kept.
 */
export class CytoscapeLayoutEngine extends LayoutEngine {
  /** The height of a box with nothing inside it. @type {number} */
  static LEAF_HEIGHT = 30;

  /** The cytoscape function. @type {Function} */
  #cytoscape;

  /** Measures the width of a text in pixels. @type {function(string): number} */
  #measure;

  /** The Cytoscape layout to run, such as "fcose" or "cose". @type {string} */
  #name;

  /** Extra options for the layout. @type {object} */
  #options;

  /**
   * Create an engine.
   *
   * @param {Function} cytoscape The cytoscape function from the library.
   * @param {function(string): number} measure Returns the width in pixels of
   * a label.
   * @param {string} name The Cytoscape layout to run.
   * @param {object} [options] Options for that layout.
   */
  constructor(cytoscape, measure, name, options = {}) {
    super();
    this.#cytoscape = cytoscape;
    this.#measure = measure;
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
    const sizes = new Map();
    const add = (node) => {
      const width = Math.max(84, this.#measure(node.label) + 28);
      sizes.set(node.id, { width, height: CytoscapeLayoutEngine.LEAF_HEIGHT });
      elements.push({
        group: 'nodes',
        data: { id: node.id, parent: node.parent?.id, w: width },
      });
      node.children.forEach(add);
    };
    view.roots.forEach(add);
    for (const e of view.edges)
      elements.push({ group: 'edges', data: { id: e.id, source: e.from.id, target: e.to.id } });
    const cy = this.#cytoscape({
      headless: true,
      styleEnabled: true,
      elements,
      style: [
        {
          selector: 'node',
          style: { width: 'data(w)', height: CytoscapeLayoutEngine.LEAF_HEIGHT },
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
        // Leave room above a box for its name, as the other engines do.
        const top = n.isParent() ? 26 - 14 : 0;
        boxes.set(n.id(), { x: b.x1, y: b.y1 - top, width: b.w, height: b.h + top });
      });
      return new Layout(boxes, performance.now() - start, new Map(), 'curved');
    } finally {
      cy.destroy();
    }
  }
}
