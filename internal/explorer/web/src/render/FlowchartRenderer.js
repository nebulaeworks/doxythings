import { EdgeRoute } from './EdgeRoute.js';

/**
 * Draws a function's flowchart with Cytoscape, laid out from top to bottom
 * by ELK: decisions as diamonds, loops as hexagons, the start and end as
 * ovals and everything else as boxes, with the ways between them routed
 * around the boxes and labelled where there is a choice.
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
      case 'end':
        return { width: Math.ceil(w) + 36, height: h + 14 };
      default:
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
        },
      },
      { selector: 'node[kind = "if"], node[kind = "switch"]', style: { shape: 'diamond', 'border-color': c('--accent'), 'text-justification': 'center' } },
      { selector: 'node[kind = "loop"]', style: { shape: 'hexagon', 'border-color': c('--accent') } },
      { selector: 'node[kind = "start"], node[kind = "end"]', style: { shape: 'ellipse', 'font-weight': 'bold', 'border-color': c('--ink') } },
      { selector: 'node[kind = "return"]', style: { 'border-color': c('--ink'), 'border-width': 1.5 } },
      { selector: 'node[kind = "throw"], node[kind = "jump"]', style: { 'border-color': c('--warn'), 'border-width': 1.5, color: c('--warn') } },
      { selector: 'node[kind = "try"], node[kind = "catch"]', style: { 'border-style': 'dashed' } },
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
          label: 'data(label)',
          'font-size': 11,
          color: c('--muted'),
          'text-background-color': c('--bg'),
          'text-background-opacity': 1,
          'text-background-padding': 2,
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
   * @param {{nodes: Array<{id: string, kind: string, label: string}>, edges: Array<{id: string, from: string, to: string, label: string}>}} chart
   * The flowchart.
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
    const sizes = new Map(chart.nodes.map((n) => [n.id, this.#size(n)]));
    const label = (text) => ({ text, width: this.#measure(text, '11px sans-serif') + 6, height: 14 });
    const result = await this.#elk.layout({
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': 'DOWN',
        'elk.edgeRouting': 'ORTHOGONAL',
        'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
        // The steps come in the order the code runs them, so a way back to
        // an earlier step is the one to turn round: loops lead back up.
        'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER',
        'elk.layered.spacing.nodeNodeBetweenLayers': '34',
        'elk.layered.spacing.edgeNodeBetweenLayers': '14',
        'elk.spacing.nodeNode': '28',
        'elk.spacing.edgeNode': '14',
        'elk.spacing.edgeEdge': '8',
        'elk.edgeLabels.placement': 'CENTER',
      },
      children: chart.nodes.map((n) => ({ id: n.id, ...sizes.get(n.id) })),
      edges: chart.edges.map((e) => ({
        id: e.id,
        sources: [e.from],
        targets: [e.to],
        labels: e.label ? [label(e.label)] : [],
      })),
    });
    if (request !== this.#request) return;
    const centres = new Map();
    for (const c of result.children ?? []) centres.set(c.id, { x: c.x + c.width / 2, y: c.y + c.height / 2 });
    this.#cy ??= this.#create();
    const cy = this.#cy;
    cy.style(this.#style()); // the theme may have changed since the last chart
    cy.batch(() => {
      cy.elements().remove();
      cy.add(
        chart.nodes.map((n) => ({
          group: 'nodes',
          data: { id: n.id, kind: n.kind, label: n.label, cov: coverage?.steps.get(n.id) ?? '', ...sizes.get(n.id) },
          position: centres.get(n.id) ?? { x: 0, y: 0 },
        })),
      );
      cy.add(
        chart.edges.map((e) => ({
          group: 'edges',
          data: { id: e.id, source: e.from, target: e.to, label: e.label, untaken: coverage?.untaken.has(e.id) ?? false },
        })),
      );
      for (const e of result.edges ?? []) {
        const s = e.sections?.[0];
        const edge = cy.getElementById(e.id);
        if (!s || edge.empty()) continue;
        const a = centres.get(edge.source().id());
        const b = centres.get(edge.target().id());
        const points = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint];
        const bends = points.length > 2 ? points.slice(1, -1) : [{ x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 }];
        const seg = EdgeRoute.segments(a, b, bends);
        if (seg === null) continue;
        edge.style({
          'curve-style': 'segments',
          'segment-weights': seg.weights,
          'segment-distances': seg.distances,
          'edge-distances': 'node-position',
          'source-endpoint': EdgeRoute.endpoint(a, points[0]),
          'target-endpoint': EdgeRoute.endpoint(b, points[points.length - 1]),
        });
      }
    });
    this.#start();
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
