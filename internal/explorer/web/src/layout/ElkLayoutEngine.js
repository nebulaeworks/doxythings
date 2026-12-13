import { LayoutEngine } from './LayoutEngine.js';
import { Layout } from './Layout.js';

/**
 * Lays views out with ELK's layered algorithm, which arranges nested boxes
 * left to right and works to keep edge crossings low. The notation gives the
 * size of each box; a box that lays out its own contents, such as an open
 * class with its members as rows, is one box to ELK, and lines to a row meet
 * it at a port on the box's side, level with the row.
 */
export class ElkLayoutEngine extends LayoutEngine {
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

  /** Decides the size of each box. @type {UmlNotation} */
  #notation;

  /** Which way the layers run: ELK's RIGHT or DOWN. @type {string} */
  #direction;

  /** Extra ELK options for a box, or null for none. @type {?function(ViewNode): object} */
  #nodeOptions;

  /**
   * Create an engine.
   *
   * @param {object} elk An ELK instance from the elkjs library.
   * @param {UmlNotation} notation Decides the size of each box.
   * @param {string} [algorithm] The ELK algorithm: "layered" (the default),
   * "stress", "force" or "mrtree".
   * @param {{direction: ?string, nodeOptions: ?function(ViewNode): object}} [options]
   * direction: "RIGHT" (the default) or "DOWN"; nodeOptions: extra ELK
   * options for each box, such as a layer constraint.
   */
  constructor(elk, notation, algorithm = 'layered', options = {}) {
    super();
    this.#algorithm = algorithm;
    this.#elk = elk;
    this.#notation = notation;
    this.#direction = options.direction ?? 'RIGHT';
    this.#nodeOptions = options.nodeOptions ?? null;
  }

  /**
   * Describe the edges for ELK. An end at a row of a box that lays out its
   * own contents becomes that box's port beside the row when ports are in
   * use, and the box itself otherwise. Lines between two rows of the same box
   * are left to the renderer.
   *
   * @param {View} view The view.
   * @param {boolean} ports Whether rows have ports.
   * @return {object[]} One ELK edge per view edge that ELK can place.
   */
  #edges(view, ports) {
    const end = (node, side) => {
      const owner = node.parent !== null && this.#notation.ownsLayout(node.parent) ? node.parent : null;
      if (owner === null) return { id: node.id, box: node.id };
      return { id: ports ? ElkLayoutEngine.#port(node.id, side) : owner.id, box: owner.id };
    };
    const out = [];
    for (const e of view.edges) {
      const a = end(e.from, 'east');
      const b = end(e.to, 'west');
      if (a.box === b.box) continue;
      out.push({ id: e.id, sources: [a.id], targets: [b.id] });
    }
    return out;
  }

  /**
   * The id of a row's port.
   *
   * @param {string} id The row's id.
   * @param {string} side "east" or "west".
   * @return {string} The port's id.
   */
  static #port(id, side) {
    return `${id}\u0000${side}`;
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
        'elk.direction': this.#direction,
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
        'elk.direction': this.#direction,
      },
      children: view.roots.map((n) => this.#toElk(n, layered)),
      edges: this.#edges(view, layered),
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
    for (const node of view.nodes.values()) {
      if (!this.#notation.ownsLayout(node) || !boxes.has(node.id)) continue;
      for (const [id, box] of this.#notation.placeInside(node, boxes.get(node.id))) boxes.set(id, box);
    }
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
   * @param {boolean} ports Whether rows get ports.
   * @return {object} The ELK node.
   */
  #toElk(node, ports) {
    const notation = this.#notation;
    if (node.children.length > 0 && !notation.ownsLayout(node)) {
      const p = notation.padding(node);
      return {
        id: node.id,
        children: node.children.map((c) => this.#toElk(c, ports)),
        layoutOptions: {
          'elk.padding': `[top=${p.top},left=${p.left},bottom=${p.bottom},right=${p.right}]`,
          'elk.nodeSize.constraints': 'MINIMUM_SIZE',
          'elk.nodeSize.minimum': `(${notation.minWidth(node)}, ${p.top + p.bottom})`,
          // ELK does not pass its algorithm down, so each box names it.
          ...(this.#algorithm === 'layered'
            ? {}
            : {
                'elk.algorithm': this.#algorithm,
                'elk.spacing.nodeNode': '40',
                'elk.direction': this.#direction,
              }),
          ...this.#nodeOptions?.(node),
        },
      };
    }
    const { width, height } = notation.size(node);
    const leaf = { id: node.id, width, height };
    const extra = this.#nodeOptions?.(node);
    if (extra) leaf.layoutOptions = { ...extra };
    if (ports && notation.ownsLayout(node)) {
      leaf.layoutOptions = { ...leaf.layoutOptions, 'elk.portConstraints': 'FIXED_POS' };
      leaf.ports = notation.anchors(node).flatMap((a) => [
        { id: ElkLayoutEngine.#port(a.id, 'west'), x: 0, y: a.y, width: 0, height: 0, layoutOptions: { 'elk.port.side': 'WEST' } },
        { id: ElkLayoutEngine.#port(a.id, 'east'), x: width, y: a.y, width: 0, height: 0, layoutOptions: { 'elk.port.side': 'EAST' } },
      ]);
    }
    return leaf;
  }
}
