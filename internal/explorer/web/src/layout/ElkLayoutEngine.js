import { LayoutEngine } from './LayoutEngine.js';
import { Layout } from './Layout.js';

/**
 * Lays views out with ELK's layered algorithm, which arranges nested boxes
 * left to right and works to keep edge crossings low.
 */
export class ElkLayoutEngine extends LayoutEngine {
  /** The height of a box with nothing inside it. @type {number} */
  static LEAF_HEIGHT = 30;

  /**
   * The most edges ELK routes itself. Every routed edge gets its own lane, so
   * past this the gaps between boxes grow faster than the view stays readable.
   * @type {number}
   */
  static MAX_ROUTED_EDGES = 60;

  /** The ELK instance. @type {object} */
  #elk;

  /** The ELK algorithm: layered, stress, force or mrtree. @type {string} */
  #algorithm;

  /** Measures the width of a text in pixels. @type {function(string): number} */
  #measure;

  /**
   * Create an engine.
   *
   * @param {object} elk An ELK instance from the elkjs library.
   * @param {function(string): number} measure Returns the width in pixels of
   * a label.
   * @param {string} [algorithm] The ELK algorithm: "layered" (the default),
   * "stress", "force" or "mrtree".
   */
  constructor(elk, measure, algorithm = 'layered') {
    super();
    this.#algorithm = algorithm;
    this.#elk = elk;
    this.#measure = measure;
  }

  /**
   * Describe the edges for ELK. Each edge is already one per pair of boxes.
   *
   * @param {View} view The view.
   * @return {object[]} One ELK edge per view edge.
   */
  #edges(view) {
    return view.edges.map((e) => ({ id: e.id, sources: [e.from.id], targets: [e.to.id] }));
  }

  /**
   * Lay a view out.
   *
   * @param {View} view The view.
   * @return {Promise<Layout>} Where every box goes.
   */
  async layout(view) {
    const layered = this.#algorithm === 'layered';
    const routed = layered && view.edges.length <= ElkLayoutEngine.MAX_ROUTED_EDGES;
    const graph = {
      id: 'root',
      layoutOptions: layered ? {
        'elk.algorithm': 'layered',
        'elk.direction': 'RIGHT',
        'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
        'elk.edgeRouting': routed ? 'ORTHOGONAL' : 'POLYLINE',
        'elk.spacing.edgeEdge': '4',
        'elk.spacing.edgeNode': '8',
        'elk.layered.spacing.edgeEdgeBetweenLayers': '4',
        'elk.layered.spacing.edgeNodeBetweenLayers': '8',
        'elk.spacing.nodeNode': '18',
        'elk.layered.spacing.nodeNodeBetweenLayers': '46',
        'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      } : {
        'elk.algorithm': this.#algorithm,
        'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
        'elk.spacing.nodeNode': '40',
        'elk.direction': 'RIGHT',
      },
      children: view.roots.map((n) => this.#toElk(n)),
      edges: this.#edges(view),
    };
    const start = performance.now();
    const result = await this.#elk.layout(graph);
    const boxes = new Map();
    const place = (node, ox, oy) => {
      for (const c of node.children ?? []) {
        const x = c.x + ox;
        const y = c.y + oy;
        boxes.set(c.id, { x, y, width: c.width, height: c.height });
        place(c, x, y);
      }
    };
    place(result, 0, 0);
    const routes = new Map();
    // Without orthogonal routing ELK's routes are rough diagonals; the renderer
    // draws those edges itself.
    for (const e of routed ? (result.edges ?? []) : []) {
      const s = e.sections?.[0];
      if (!s) continue;
      // ELK gives route points relative to the box that holds the edge.
      const o = boxes.get(e.container) ?? { x: 0, y: 0 };
      const points = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint];
      routes.set(
        e.id,
        points.map((p) => ({ x: p.x + o.x, y: p.y + o.y })),
      );
    }
    return new Layout(boxes, performance.now() - start, routes, layered ? 'orthogonal' : 'curved');
  }

  /**
   * Describe a box and the boxes inside it for ELK.
   *
   * @param {ViewNode} node The box.
   * @return {object} The ELK node.
   */
  #toElk(node) {
    if (node.children.length > 0) {
      return {
        id: node.id,
        children: node.children.map((c) => this.#toElk(c)),
        layoutOptions: {
          'elk.padding': '[top=26,left=12,bottom=12,right=12]',
          // ELK does not pass its algorithm down, so each box names it.
          ...(this.#algorithm === 'layered'
            ? {}
            : {
                'elk.algorithm': this.#algorithm,
                'elk.spacing.nodeNode': '40',
                'elk.direction': 'RIGHT',
              }),
        },
      };
    }
    return {
      id: node.id,
      width: Math.max(84, this.#measure(node.label) + 28),
      height: ElkLayoutEngine.LEAF_HEIGHT,
    };
  }
}
