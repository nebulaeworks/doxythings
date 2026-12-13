import { EdgeRoute } from './EdgeRoute.js';
import { Icons } from '../ui/Icons.js';

/**
 * Draws a function's flowchart with Cytoscape, laid out from top to bottom
 * by ELK: decisions as diamonds and everything else as boxes. The start is filled in the accent colour; the ways out of the
 * function, returns and throws nothing catches, are pills with a double
 * border. Loops, try blocks and handlers sit in frames, titled at the top
 * with a line across under the title: a loop's title is its head, a
 * handler's its catch. A loop's "next iteration" is a dashed pill at its
 * foot. The ways between boxes are
 * routed around them, the main line kept straight, and labelled at the
 * decision they leave.
 */
export class FlowchartRenderer {
  /** The font of the boxes' text. @type {string} */
  static FONT = '12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  /** The kinds of box that are frames around others. @type {string[]} */
  static FRAMES = Object.freeze(['loop-frame', 'try-frame', 'catch-frame']);

  /** The size of the icon at the right of a frame's title that collapses or opens it. @type {number} */
  static ICON = 14;

  /** How far a frame's title starts from its left edge. @type {number} */
  static TITLE_INDENT = 14;

  /** The room at the right of a frame's title for its icon. @type {number} */
  static ICON_ROOM = 34;

  /** How long after a toggle another click on it is ignored, so a double-click does not undo it. @type {number} */
  static TOGGLE_PAUSE = 400;

  /** When a frame was last toggled. @type {number} */
  #toggled = 0;

  /** The space above and below a frame's title, each. @type {number} */
  static TITLE_GAP = 8;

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

  /** Called with a box's id when it is clicked, double-clicked, or its frame's mark clicked. @type {{select: function(?string): void, activate: function(string): void, toggle: ?function(string): void}} */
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
   * @param {{select: function(?string): void, activate: function(string): void, toggle: ?function(string): void}} handlers
   * What to do when a box is clicked (or the background, with null), when
   * a box or a way is double-clicked, and when the mark at the start of a
   * frame's title is clicked, to collapse or open it.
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
    if (node.kind === 'folded') {
      return {
        width: Math.ceil(this.#titleWidth(node.label)) + FlowchartRenderer.TITLE_INDENT + FlowchartRenderer.ICON_ROOM,
        height: FlowchartRenderer.#titleHeight(node.label),
      };
    }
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
      case 'next':
        return { width: Math.ceil(w) + 22 + h, height: h + 12 };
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
      {
        selector: 'node[kind = "next"]',
        style: { 'corner-radius': 'data(radius)', 'border-color': c('--accent'), 'border-style': 'dashed', color: c('--accent') },
      },
      { selector: 'node[?quiet]', style: { color: c('--muted'), 'border-style': 'dotted' } },
      { selector: 'node[kind = "throw"], node[kind = "jump"]', style: { 'border-color': c('--warn'), 'border-width': 1.5, color: c('--warn') } },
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
      {
        selector: 'node[kind = "loop-frame"], node[kind = "try-frame"], node[kind = "catch-frame"], node[kind = "folded"]',
        style: {
          'background-color': c('--hover'),
          'background-opacity': 0.45,
          'border-color': c('--border'),
          'z-index': 0,
          'z-index-compare': 'manual',
          'text-valign': 'top',
          'text-halign': 'left',
          'text-margin-x': 'data(tx)',
          'text-margin-y': 'data(ty)',
          'font-weight': 'bold',
          'text-background-padding': 3,
          'text-background-shape': 'round-rectangle',
        },
      },
      { selector: 'node[kind = "loop-frame"]', style: { 'border-color': c('--accent'), color: c('--accent') } },
      { selector: 'node[kind = "try-frame"]', style: { 'border-color': c('--warn'), 'border-style': 'dashed', color: c('--warn') } },
      { selector: 'node[kind = "catch-frame"]', style: { 'border-color': c('--warn'), color: c('--warn') } },
      // A collapsed frame is a box drawn like its frame, its title at the top.
      { selector: 'node[kind = "folded"]', style: { 'background-opacity': 1, 'background-color': c('--panel'), 'border-width': 1.5, 'z-index': 2 } },
      { selector: 'node[kind = "folded"][frame = "loop-frame"]', style: { 'border-color': c('--accent'), color: c('--accent') } },
      { selector: 'node[kind = "folded"][frame != "loop-frame"]', style: { 'border-color': c('--warn'), color: c('--warn') } },
      { selector: 'node[kind = "folded"][frame = "try-frame"]', style: { 'border-style': 'dashed' } },
      // The icon at the right of a frame's title: arrows in to collapse an
      // open frame, arrows out to open a collapsed one.
      ...this.#icons(),
      {
        // The line under a frame's title, across the frame.
        selector: 'node[kind = "rule"]',
        style: { shape: 'rectangle', 'border-width': 0, 'background-color': c('--accent'), label: '', events: 'no', 'z-index': 1, 'z-index-compare': 'manual' },
      },
      { selector: 'node[kind = "rule"][frame != "loop-frame"]', style: { 'background-color': c('--warn') } },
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
      { selector: 'edge[?caught]', style: { 'line-style': 'dashed', 'line-color': c('--warn'), 'target-arrow-color': c('--warn'), color: c('--warn') } },
      { selector: 'node[cov = "run"]', style: { 'background-color': c('--cov-run') } },
      { selector: 'node[cov = "partial"]', style: { 'background-color': c('--cov-partial') } },
      { selector: 'node[cov = "never"]', style: { 'background-color': c('--cov-never') } },
      // A loop's coverage is its head's, shown behind the frame's title.
      { selector: 'node[head = "run"]', style: { 'text-background-color': c('--cov-run'), 'text-background-opacity': 1 } },
      { selector: 'node[head = "partial"]', style: { 'text-background-color': c('--cov-partial'), 'text-background-opacity': 1 } },
      { selector: 'node[head = "never"]', style: { 'text-background-color': c('--cov-never'), 'text-background-opacity': 1 } },
      {
        selector: 'edge[?untaken]',
        style: { 'line-color': c('--heat-warn'), 'target-arrow-color': c('--heat-warn'), 'line-style': 'dashed', color: c('--heat-warn') },
      },
    ];
  }

  /**
   * The styles that put the collapse or open icon at the right of each
   * frame's title, in the frame's colour.
   *
   * @return {object[]} The styles.
   */
  #icons() {
    const at = (FlowchartRenderer.LINE + 2 * FlowchartRenderer.TITLE_GAP - FlowchartRenderer.ICON) / 2;
    const icon = (name, colour) => ({
      'background-image': Icons.dataUri(name, this.#css(colour)),
      'background-width': FlowchartRenderer.ICON,
      'background-height': FlowchartRenderer.ICON,
      'background-position-x': 'data(iconX)',
      'background-position-y': at,
      'background-fit': 'none',
      'background-clip': 'none',
      'background-image-containment': 'over',
    });
    return [
      { selector: 'node[kind = "loop-frame"]', style: icon('fold', '--accent') },
      { selector: 'node[kind = "try-frame"], node[kind = "catch-frame"]', style: icon('fold', '--warn') },
      { selector: 'node[kind = "folded"][frame = "loop-frame"]', style: icon('unfold', '--accent') },
      { selector: 'node[kind = "folded"][frame != "loop-frame"]', style: icon('unfold', '--warn') },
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
   * @param {?{id: string, x: number, y: number}} [anchor] A box to keep
   * where it is on the screen, its top right corner at x and y, as after
   * collapsing or opening it; null shows the chart afresh.
   * @return {Promise<void>} Settles once it is drawn, or dropped for a later one.
   */
  async show(chart, coverage = null, anchor = null) {
    const request = ++this.#request;
    chart = {
      nodes: chart.nodes.map((n) => {
        const b = coverage?.branches.get(n.id);
        return b ? { ...n, label: `${n.label}\n${b.taken} of ${b.total} branches` } : n;
      }),
      edges: chart.edges,
    };
    const framed = (n) => FlowchartRenderer.FRAMES.includes(n.kind);
    const sizes = new Map(chart.nodes.filter((n) => !framed(n)).map((n) => [n.id, this.#size(n)]));
    const label = (text) => ({ text, width: this.#measure(text, '11px sans-serif') + 6, height: 14 });
    const elkNodes = new Map();
    const top = [];
    for (const n of chart.nodes) {
      const node = framed(n) ? { id: n.id, children: [], layoutOptions: this.#frameOptions(n) } : { id: n.id, ...sizes.get(n.id) };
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
        // Loops have no ways back up; a cycle through a goto is broken by
        // the order the code runs in.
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
      edges: chart.edges.map((e) => ({
        id: e.id,
        sources: [e.from],
        targets: [e.to],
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
              frame: n.frame ?? '',
              quiet: n.quiet ?? false,
              cov: n.kind === 'start' || framed(n) ? '' : (coverage?.steps.get(n.id) ?? ''),
              head: framed(n) ? (coverage?.steps.get(n.id) ?? '') : '',
              radius: size.height / 2,
              tx: this.#titleWidth(n.label) + FlowchartRenderer.TITLE_INDENT,
              iconX: size.width - FlowchartRenderer.ICON - (FlowchartRenderer.LINE + 2 * FlowchartRenderer.TITLE_GAP - FlowchartRenderer.ICON) / 2 - 2,
              ty: n.label.split('\n').length * FlowchartRenderer.LINE + FlowchartRenderer.TITLE_GAP,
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
            caught: e.caught ?? false,
            offset: Math.max(18, this.#measure(e.label, '11px sans-serif') / 2 + 12),
            untaken: coverage?.untaken.has(e.id) ?? false,
          },
        })),
      );
      // A titled frame has a line across it under the title.
      cy.add(
        chart.nodes
          .filter((n) => framed(n) && n.label !== '' && boxes.has(n.id))
          .map((n) => {
            const b = boxes.get(n.id);
            return {
              group: 'nodes',
              data: { id: `${n.id}-rule`, kind: 'rule', frame: n.kind, label: '', width: b.width - 1, height: 1 },
              position: { x: b.x + b.width / 2, y: b.y + FlowchartRenderer.#titleHeight(n.label) },
            };
          }),
      );
      for (const e of result.edges ?? []) this.#route(cy, e, centres, boxes);
    });
    const kept = anchor === null ? null : cy.getElementById(anchor.id);
    if (kept === null || kept.empty()) {
      this.#start();
      return;
    }
    // Keep the icon that was clicked where it was.
    const bb = kept.boundingBox({ includeLabels: false });
    const zoom = cy.zoom();
    cy.pan({ x: anchor.x - bb.x2 * zoom, y: anchor.y - bb.y1 * zoom });
  }

  /**
   * Where a box is on the screen, to keep it there when the chart is
   * drawn again.
   *
   * @param {string} id The box.
   * @return {?{id: string, x: number, y: number}} Its top right corner,
   * where a frame's icon is, or null when it is not drawn.
   */
  anchorOf(id) {
    const node = this.#cy?.getElementById(id);
    if (!node || node.empty()) return null;
    const bb = node.renderedBoundingBox({ includeLabels: false });
    return { id, x: bb.x2, y: bb.y1 };
  }

  /**
   * Whether a click on a box landed on the icon at the right of a frame's
   * title.
   *
   * @param {object} node The box.
   * @param {{x: number, y: number}} at Where the click was, in the
   * chart's coordinates.
   * @return {boolean} True on a frame's icon.
   */
  #onMark(node, at) {
    const kind = node.data('kind');
    if (!FlowchartRenderer.FRAMES.includes(kind) && kind !== 'folded') return false;
    const bb = node.boundingBox({ includeLabels: false });
    return at.x >= bb.x2 - FlowchartRenderer.ICON_ROOM + 4 && at.x <= bb.x2 && at.y >= bb.y1 && at.y <= bb.y1 + FlowchartRenderer.LINE + 2 * FlowchartRenderer.TITLE_GAP;
  }

  /**
   * The width of a frame's title.
   *
   * @param {string} title The title, perhaps over several lines.
   * @return {number} The width of its longest line, in bold.
   */
  #titleWidth(title) {
    return title === '' ? 0 : Math.max(...title.split('\n').map((l) => this.#measure(l, `bold ${FlowchartRenderer.FONT}`)));
  }

  /**
   * The height of a frame's title area, down to the line under it.
   *
   * @param {string} title The title.
   * @return {number} The height.
   */
  static #titleHeight(title) {
    return title.split('\n').length * FlowchartRenderer.LINE + 2 * FlowchartRenderer.TITLE_GAP;
  }

  /**
   * The layout options of a frame: room at the top for its title, and at
   * least the title's width.
   *
   * @param {{label: string}} frame The frame.
   * @return {object} The ELK options.
   */
  #frameOptions(frame) {
    const lines = frame.label === '' ? 0 : frame.label.split('\n').length;
    const top = lines === 0 ? 14 : FlowchartRenderer.#titleHeight(frame.label) + 14;
    return {
      'elk.padding': `[top=${top},left=14,bottom=14,right=14]`,
      'elk.nodeSize.constraints': 'MINIMUM_SIZE',
      // ELK reads a frame's minimum size across the layout's direction:
      // laid out downwards, it is given height first.
      'elk.nodeSize.minimum': `(${top + 14},${Math.ceil(this.#titleWidth(frame.label)) + FlowchartRenderer.TITLE_INDENT + FlowchartRenderer.ICON_ROOM})`,
    };
  }

  /**
   * Draw a way along the route ELK found for it.
   *
   * @param {object} cy The Cytoscape instance.
   * @param {object} routed The way as ELK gives it back.
   * @param {Map<string, {x: number, y: number}>} centres The boxes' centres.
   * @param {Map<string, {x: number, y: number}>} boxes The boxes' corners,
   * which a way inside a frame is placed from.
   */
  #route(cy, routed, centres, boxes) {
    const s = routed.sections?.[0];
    const edge = cy.getElementById(routed.id);
    if (!s || edge.empty()) return;
    const at = routed.container && routed.container !== 'root' ? (boxes.get(routed.container) ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
    const shift = (p) => ({ x: p.x + at.x, y: p.y + at.y });
    const a = centres.get(edge.source().id());
    const b = centres.get(edge.target().id());
    const points = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map(shift);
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
    cy.on('tap', 'node', (e) => {
      if (this.#handlers.toggle && this.#onMark(e.target, e.position)) {
        const now = Date.now();
        if (now - this.#toggled < FlowchartRenderer.TOGGLE_PAUSE) return;
        this.#toggled = now;
        this.#handlers.toggle(e.target.id());
        return;
      }
      this.#handlers.select(e.target.id());
    });
    cy.on('tap', (e) => {
      if (e.target === cy) this.#handlers.select(null);
    });
    cy.on('dbltap', 'node, edge', (e) => {
      if (e.target.isNode() && this.#handlers.toggle && this.#onMark(e.target, e.position)) return;
      this.#handlers.activate(e.target.id());
    });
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
