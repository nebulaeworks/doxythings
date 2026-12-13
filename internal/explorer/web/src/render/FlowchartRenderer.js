import { EdgeRoute } from './EdgeRoute.js';

/**
 * Draws a function's flowchart with Cytoscape, laid out from top to bottom
 * by ELK: decisions as diamonds, loop heads as hexagons and everything else
 * as boxes. The start is filled in the accent colour; the ways out of the
 * function, returns and throws nothing catches, are pills with a double
 * border. Loops and try blocks sit in frames. The ways between boxes are
 * routed around them, the main line kept straight, and labelled at the
 * decision they leave.
 */
export class FlowchartRenderer {
  /** The font of the boxes' text. @type {string} */
  static FONT = '12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  /** The height of a line of text. @type {number} */
  static LINE = 16;

  /** The most a fit zooms in, so a short function is not drawn huge. @type {number} */
  static MAX_FIT_ZOOM = 1.25;

  /** The least zoom a new chart opens at, so its text can be read. @type {number} */
  static MIN_READABLE_ZOOM = 0.7;

  /** The Cytoscape library. @type {function(object): object} */
  #cytoscape;

  /** The ELK instance. @type {object} */
  #elk;

  /** The element drawn in. @type {HTMLElement} */
  #container;

  /** Measures text: (text, font) to width. @type {function(string, string): number} */
  #measure;

  /** Reads a theme colour, given a CSS variable. @type {function(string): string} */
  #css;

  /** Called with a box's id when it is clicked, and when it is double-clicked. @type {{select: function(?string): void, activate: function(string): void}} */
  #handlers;

  /** The Cytoscape instance, made with the first chart. @type {?object} */
  #cy = null;

  /** Identifies the latest chart, so an older layout is dropped. @type {number} */
  #request = 0;

  /**
   * Create a renderer.
   *
   * @param {function(object): object} cytoscape The Cytoscape library.
   * @param {object} elk An ELK instance.
   * @param {HTMLElement} container The element to draw in.
   * @param {function(string, string): number} measure Measures text in a font.
   * @param {function(string): string} css Reads a theme colour, given a CSS
   * variable such as "--ink".
   * @param {{select: function(?string): void, activate: function(string): void}} handlers
   * What to do when a box is clicked (or the background, with null), and
   * when a box is double-clicked.
   * @param {?WheelGestures} [gestures] Decides whether scrolling zooms or
   * pans, as on the main picture; null leaves the wheel to Cytoscape.
   */
  constructor(cytoscape, elk, container, measure, css, handlers, gestures = null) {
    this.#cytoscape = cytoscape;
    this.#elk = elk;
    this.#container = container;
    this.#measure = measure;
    this.#css = css;
    this.#handlers = handlers;
    if (gestures !== null) gestures.listen(container, () => this.#cy);
  }

  /**
   * The size of a box for its kind and text.
   *
   * @param {{kind: string, label: string}} node The box.
   * @return {{width: number, height: number}} Its size.
   */
  #size(node) {
    if (node.kind === 'join') return { width: 8, height: 8 };
    const lines = node.label.split('\n');
    const w = Math.max(24, ...lines.map((l) => this.#measure(l, FlowchartRenderer.FONT)));
    const h = lines.length * FlowchartRenderer.LINE;
    switch (node.kind) {
      case 'if':
      case 'switch': {
        // A diamond holds a w by h box when w / W + h / H is at most 1;
        // past two lines of text, twice each way keeps it from growing wide.
        const height = Math.max(h + 36, 2 * h);
        return { width: Math.ceil((w * height) / (height - h)) + 16, height };
      }
      case 'loop':
        return { width: Math.ceil(w) + 64, height: h + 18 };
      case 'start':
        return { width: Math.ceil(w) + 22 + h, height: h + 14 };
      default:
        if (node.exits) return { width: Math.ceil(w) + 22 + h, height: h + 14 };
        return { width: Math.ceil(w) + 22, height: h + 12 };
    }
  }

  /**
   * The Cytoscape styles, in the theme's colours.
   *
   * @return {object[]} The stylesheet.
   */
  #style() {
    const c = (name) => this.#css(name);
    return [
      {
        selector: 'node',
        style: {
          shape: 'round-rectangle',
          width: 'data(width)',
          height: 'data(height)',
          label: 'data(label)',
          'font-family': FlowchartRenderer.FONT.split(' ').slice(1).join(' '),
          'font-size': 12,
          'line-height': FlowchartRenderer.LINE / 12,
          'text-wrap': 'wrap',
          'text-valign': 'center',
          'text-halign': 'center',
          'text-justification': 'left',
          color: c('--ink'),
          'background-color': c('--panel'),
          'border-width': 1,
          'border-color': c('--border'),
          'z-index': 2,
          'z-index-compare': 'manual',
        },
      },
      { selector: 'node[kind = "if"], node[kind = "switch"]', style: { shape: 'diamond', 'border-color': c('--accent'), 'text-justification': 'center' } },
      { selector: 'node[kind = "loop"]', style: { shape: 'hexagon', 'border-color': c('--accent') } },
      { selector: 'node[?quiet]', style: { color: c('--muted'), 'border-style': 'dotted' } },
      { selector: 'node[kind = "throw"], node[kind = "jump"]', style: { 'border-color': c('--warn'), 'border-width': 1.5, color: c('--warn') } },
      { selector: 'node[kind = "catch"]', style: { 'border-color': c('--warn'), 'border-style': 'dashed' } },
      {
        selector: 'node[?exits]',
        style: { 'corner-radius': 'data(radius)', 'border-style': 'double', 'border-width': 4, 'font-weight': 'bold' },
      },
      { selector: 'node[?exits][kind != "throw"]', style: { 'border-color': c('--ink') } },
      {
        selector: 'node[kind = "start"]',
        style: {
          'corner-radius': 'data(radius)',
          'background-color': c('--accent'),
          'border-color': c('--accent'),
          color: c('--bg'),
          'font-weight': 'bold',
        },
      },
      { selector: 'node[kind = "join"]', style: { shape: 'ellipse', 'background-color': c('--muted'), 'border-width': 0, label: '' } },
      {
        selector: 'node[kind = "loop-frame"], node[kind = "try-frame"]',
        style: {
          'background-color': c('--hover'),
          'background-opacity': 0.45,
          'border-color': c('--border'),
          'z-index': 0,
          'z-index-compare': 'manual',
          events: 'no',
          'text-valign': 'top',
          'text-halign': 'left',
          'text-margin-x': 'data(tx)',
          'text-margin-y': 18,
          'font-weight': 'bold',
          color: c('--warn'),
        },
      },
      { selector: 'node[kind = "try-frame"]', style: { 'border-color': c('--warn'), 'border-style': 'dashed' } },
      { selector: 'node:selected', style: { 'border-color': c('--accent'), 'border-width': 3 } },
      {
        selector: 'edge',
        style: {
          width: 1.3,
          'line-color': c('--muted'),
          'target-arrow-color': c('--muted'),
          'target-arrow-shape': 'triangle',
          'arrow-scale': 0.8,
          'curve-style': 'straight',
          'source-label': 'data(label)',
          'source-text-offset': 'data(offset)',
          'font-size': 11,
          color: c('--muted'),
          'text-background-color': c('--bg'),
          'text-background-opacity': 1,
          'text-background-padding': 2,
          'z-index': 1,
          'z-index-compare': 'manual',
        },
      },
      { selector: 'edge[label = "throws"]', style: { 'line-style': 'dashed' } },
      { selector: 'node[cov = "run"]', style: { 'background-color': c('--cov-run') } },
      { selector: 'node[cov = "partial"]', style: { 'background-color': c('--cov-partial') } },
      { selector: 'node[cov = "never"]', style: { 'background-color': c('--cov-never') } },
      {
        selector: 'edge[?untaken]',
        style: { 'line-color': c('--heat-warn'), 'target-arrow-color': c('--heat-warn'), 'line-style': 'dashed', color: c('--heat-warn') },
      },
    ];
  }

  /**
   * Draw a flowchart, replacing the one before.
   *
   * @param {{nodes: Array<{id: string, kind: string, label: string, parent: ?string, exits: boolean, quiet: boolean}>, edges: Array<{id: string, from: string, to: string, label: string, main: boolean}>}} chart
   * The flowchart, from Flowchart.
   * @param {?{steps: Map<string, string>, branches: Map<string, {total: number, taken: number}>, untaken: Set<string>}} [coverage]
   * What the tests ran, from FlowCoverage, to tint the steps, note the
   * decisions that saw only some outcomes and dash the ways never taken;
   * null draws none of it.
   * @return {Promise<void>} Settles once it is drawn, or dropped for a later one.
   */
  async show(chart, coverage = null) {
    const request = ++this.#request;
    chart = {
      nodes: chart.nodes.map((n) => {
        const b = coverage?.branches.get(n.id);
        return b ? { ...n, label: `${n.label}\n${b.taken} of ${b.total} branches` } : n;
      }),
      edges: chart.edges,
    };
    const framed = (n) => n.kind === 'loop-frame' || n.kind === 'try-frame';
    const sizes = new Map(chart.nodes.filter((n) => !framed(n)).map((n) => [n.id, this.#size(n)]));
    const label = (text) => ({ text, width: this.#measure(text, '11px sans-serif') + 6, height: 14 });
    const elkNodes = new Map();
    const top = [];
    for (const n of chart.nodes) {
      const node = framed(n)
        ? { id: n.id, children: [], layoutOptions: { 'elk.padding': n.label ? '[top=34,left=14,bottom=14,right=14]' : '[top=14,left=14,bottom=14,right=14]' } }
        : { id: n.id, ...sizes.get(n.id) };
      elkNodes.set(n.id, node);
      (n.parent ? elkNodes.get(n.parent).children : top).push(node);
    }
    const result = await this.#elk.layout({
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': 'DOWN',
        'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
        'elk.edgeRouting': 'ORTHOGONAL',
        'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
        // Ways back to a loop's head come reversed; any cycle left, as
        // through a goto, is broken by the order the code runs in.
        'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER',
        'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
        'elk.layered.nodePlacement.bk.fixedAlignment': 'BALANCED',
        'elk.layered.spacing.nodeNodeBetweenLayers': '34',
        'elk.layered.spacing.edgeNodeBetweenLayers': '14',
        'elk.spacing.nodeNode': '28',
        'elk.spacing.edgeNode': '14',
        'elk.spacing.edgeEdge': '8',
        'elk.edgeLabels.placement': 'TAIL',
      },
      children: top,
      // A way back up to a loop's head is given the other way round, so
      // the layout has no cycles to break and keeps every head on top.
      edges: chart.edges.map((e) => ({
        id: e.id,
        sources: [e.back ? e.to : e.from],
        targets: [e.back ? e.from : e.to],
        labels: e.label ? [label(e.label)] : [],
        // The main line is kept straight; the ways to the side bend.
        layoutOptions: e.main ? { 'elk.layered.priority.straightness': '20', 'elk.layered.priority.direction': '10' } : {},
      })),
    });
    if (request !== this.#request) return;
    // ELK places a frame's boxes, and the ways inside it, from the frame's
    // corner; the drawing needs them from the chart's.
    const boxes = new Map();
    const place = (list, dx, dy) => {
      for (const c of list ?? []) {
        const x = c.x + dx;
        const y = c.y + dy;
        boxes.set(c.id, { x, y, width: c.width, height: c.height });
        place(c.children, x, y);
      }
    };
    place(result.children, 0, 0);
    const centres = new Map([...boxes].map(([id, b]) => [id, { x: b.x + b.width / 2, y: b.y + b.height / 2 }]));
    this.#cy ??= this.#create();
    const cy = this.#cy;
    cy.style(this.#style()); // the theme may have changed since the last chart
    cy.batch(() => {
      cy.elements().remove();
      cy.add(
        chart.nodes.map((n) => {
          const box = boxes.get(n.id) ?? { width: 0, height: 0 };
          const size = framed(n) ? { width: box.width, height: box.height } : sizes.get(n.id);
          return {
            group: 'nodes',
            data: {
              id: n.id,
              kind: n.kind,
              label: n.label,
              exits: n.exits ?? false,
              quiet: n.quiet ?? false,
              cov: n.kind === 'start' ? '' : (coverage?.steps.get(n.id) ?? ''),
              radius: size.height / 2,
              tx: n.label ? this.#measure(n.label, FlowchartRenderer.FONT) + 12 : 0,
              ...size,
            },
            position: centres.get(n.id) ?? { x: 0, y: 0 },
          };
        }),
      );
      cy.add(
        chart.edges.map((e) => ({
          group: 'edges',
          data: {
            id: e.id,
            source: e.from,
            target: e.to,
            label: e.label,
            offset: Math.max(18, this.#measure(e.label, '11px sans-serif') / 2 + 12),
            untaken: coverage?.untaken.has(e.id) ?? false,
          },
        })),
      );
      const back = new Set(chart.edges.filter((e) => e.back).map((e) => e.id));
      for (const e of result.edges ?? []) this.#route(cy, e, centres, boxes, back.has(e.id));
    });
    this.#start();
  }

  /**
   * Draw a way along the route ELK found for it.
   *
   * @param {object} cy The Cytoscape instance.
   * @param {object} routed The way as ELK gives it back.
   * @param {Map<string, {x: number, y: number}>} centres The boxes' centres.
   * @param {Map<string, {x: number, y: number}>} boxes The boxes' corners,
   * which a way inside a frame is placed from.
   * @param {boolean} reversed Whether the layout was given the way the
   * other way round.
   */
  #route(cy, routed, centres, boxes, reversed) {
    const s = routed.sections?.[0];
    const edge = cy.getElementById(routed.id);
    if (!s || edge.empty()) return;
    const at = routed.container && routed.container !== 'root' ? (boxes.get(routed.container) ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
    const shift = (p) => ({ x: p.x + at.x, y: p.y + at.y });
    const a = centres.get(edge.source().id());
    const b = centres.get(edge.target().id());
    const points = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map(shift);
    if (reversed) points.reverse();
    const bends = points.length > 2 ? points.slice(1, -1) : [{ x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 }];
    const seg = EdgeRoute.segments(a, b, bends);
    if (seg === null) return;
    edge.style({
      'curve-style': 'segments',
      'segment-weights': seg.weights,
      'segment-distances': seg.distances,
      'edge-distances': 'node-position',
      'source-endpoint': EdgeRoute.endpoint(a, points[0]),
      'target-endpoint': EdgeRoute.endpoint(b, points[points.length - 1]),
    });
  }

  /**
   * Show a new chart: all of it, or, when that would make its text too
   * small to read, its top at a readable size, to scroll down from.
   */
  #start() {
    const cy = this.#cy;
    this.fit();
    if (cy.zoom() >= FlowchartRenderer.MIN_READABLE_ZOOM) return;
    const bb = cy.elements().boundingBox();
    const zoom = Math.min(FlowchartRenderer.MAX_FIT_ZOOM, 1, Math.max(FlowchartRenderer.MIN_READABLE_ZOOM, (cy.width() - 48) / bb.w));
    cy.zoom(zoom);
    cy.pan({ x: (cy.width() - bb.w * zoom) / 2 - bb.x1 * zoom, y: 24 - bb.y1 * zoom });
  }

  /**
   * Make the Cytoscape instance and listen to it.
   *
   * @return {object} The instance.
   */
  #create() {
    const cy = this.#cytoscape({
      container: this.#container,
      style: this.#style(),
      autoungrabify: true,
      boxSelectionEnabled: false,
      minZoom: 0.15,
      maxZoom: 3,
    });
    cy.on('tap', 'node', (e) => this.#handlers.select(e.target.id()));
    cy.on('tap', (e) => {
      if (e.target === cy) this.#handlers.select(null);
    });
    cy.on('dbltap', 'node', (e) => this.#handlers.activate(e.target.id()));
    return cy;
  }

  /**
   * Fit the chart to the window, zooming in no more than MAX_FIT_ZOOM.
   */
  fit() {
    const cy = this.#cy;
    if (cy === null) return;
    cy.resize();
    cy.fit(undefined, 24);
    if (cy.zoom() > FlowchartRenderer.MAX_FIT_ZOOM) {
      cy.zoom(FlowchartRenderer.MAX_FIT_ZOOM);
      cy.center();
    }
  }

  /**
   * Mark a box as chosen, or none.
   *
   * @param {?string} id The box, or null.
   */
  select(id) {
    const cy = this.#cy;
    if (cy === null) return;
    cy.nodes().unselect();
    if (id !== null) cy.getElementById(id).select();
  }

  /**
   * A picture of the chart.
   *
   * @return {Promise<Blob>} A PNG at twice the screen's scale.
   */
  image() {
    return this.#cy.png({ output: 'blob-promise', full: true, scale: 2, bg: this.#css('--bg') });
  }
}
