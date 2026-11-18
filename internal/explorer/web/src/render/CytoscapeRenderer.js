import { EdgeRoute } from './EdgeRoute.js';
import { Renderer } from './Renderer.js';

/**
 * Draws views with Cytoscape.js: nested boxes with orthogonal edges, pan and
 * zoom, and clicks reported to the handlers. Colours come from the page's CSS
 * variables, so the page's theme decides how it looks.
 */
export class CytoscapeRenderer extends Renderer {
  /** How long a double click may take, in milliseconds. @type {number} */
  static DOUBLE_CLICK_MS = 320;

  /** Views with this many boxes or more change without animation, to stay fast. @type {number} */
  static ANIMATE_BELOW = 250;

  /** How far the mouse must move before a press on a box is a drag. @type {number} */
  static DRAG_PIXELS = 4;

  /** The Cytoscape instance. @type {object} */
  #cy;

  /** The element the page's CSS variables are read from. @type {Element} */
  #themeRoot;

  /** A drag that started on a box or line, which pans the picture; null when none. @type {?{x: number, y: number, moved: boolean}} */
  #drag = null;

  /** Whether the last press turned into a drag, so its click is not a selection. @type {boolean} */
  #dragged = false;

  /** How long changes take to animate, in milliseconds; 0 for none. @type {number} */
  #animationMs;

  /** The last box clicked and when, to recognise a double click. @type {{id: ?string, time: number}} */
  #lastTap = { id: null, time: 0 };

  /**
   * Create a renderer.
   *
   * @param {Function} cytoscape The cytoscape function from the library.
   * @param {Element} container The element to draw in.
   * @param {Element} themeRoot The element whose CSS variables set the colours.
   * @param {RendererHandlers} handlers What to call when the user acts.
   * @param {number} [animationMs] How long changes take to animate, in
   * milliseconds; 0 turns animation off.
   */
  constructor(cytoscape, container, themeRoot, handlers, animationMs = 300) {
    super(handlers);
    this.#animationMs = animationMs;
    this.#themeRoot = themeRoot;
    this.#cy = cytoscape({
      container,
      elements: [],
      style: this.#style(),
      wheelSensitivity: 0.25,
      minZoom: 0.05,
      maxZoom: 3,
      boxSelectionEnabled: false,
      autoungrabify: true, // the layout decides where boxes go, and routed edges depend on it
    });
    // The container changes size when the sidebar is hidden or the window is resized.
    if (typeof ResizeObserver !== 'undefined')
      new ResizeObserver(() => this.#cy.resize()).observe(container);
    this.#cy.on('tapstart', (e) => this.#dragStart(e));
    this.#cy.on('tapdrag', (e) => this.#dragMove(e));
    this.#cy.on('tapend', () => (this.#drag = null));
    this.#cy.on('tap', 'node', (e) => this.#tapped(e));
    this.#cy.on('tap', 'edge', (e) => {
      if (!this.#dragged) this.handlers.select(e.target.id(), false);
    });
    this.#cy.on('cxttap', 'node', (e) => {
      const oe = e.originalEvent;
      this.handlers.context(e.target.id(), oe.clientX, oe.clientY);
    });
    this.#cy.on('tap', (e) => {
      if (e.target === this.#cy && !this.#dragged) this.handlers.background();
    });
  }

  /**
   * Light up some lines and the boxes along them, and fade everything else.
   * Boxes that hold a lit box stay clear, so it is never left floating.
   *
   * @param {?Set<string>} edgeIds The lines to light up, or null to clear.
   * @param {Set<string>} nodeIds The boxes along them.
   */
  highlight(edgeIds, nodeIds) {
    const cy = this.#cy;
    cy.batch(() => {
      cy.elements().removeClass('faded lit');
      if (edgeIds === null || edgeIds.size === 0) return;
      const lines = cy.edges().filter((e) => edgeIds.has(e.id()));
      const ends = cy.nodes().filter((n) => nodeIds.has(n.id()));
      const selected = cy.elements(':selected');
      const keep = lines.union(ends).union(selected).union(ends.union(selected).nodes().ancestors());
      cy.elements().not(keep).addClass('faded');
      lines.addClass('lit');
      ends.addClass('lit');
    });
  }

  /**
   * Note where a press began. Boxes cannot be dragged, so a drag that starts
   * on one pans the picture instead, as one that starts on the background does.
   *
   * @param {object} event The Cytoscape event.
   */
  #dragStart(event) {
    this.#dragged = false;
    const p = this.#mouse(event);
    this.#drag = event.target === this.#cy || p === null ? null : { x: p.x, y: p.y, moved: false };
  }

  /**
   * Where the mouse is, from the browser's event. The library's own position
   * can lag behind a click that follows a move very closely.
   *
   * @param {object} event The Cytoscape event.
   * @return {?{x: number, y: number}} The position in pixels from the
   * top-left of the picture, or null when the event has no mouse.
   */
  #mouse(event) {
    const oe = event.originalEvent;
    if (!oe || oe.clientX === undefined) return null;
    const box = this.#cy.container().getBoundingClientRect();
    return { x: oe.clientX - box.left, y: oe.clientY - box.top };
  }

  /**
   * Pan the picture as the mouse moves, once it has moved far enough that
   * the press is a drag and not a click.
   *
   * @param {object} event The Cytoscape event.
   */
  #dragMove(event) {
    const d = this.#drag;
    const down = event.originalEvent && (event.originalEvent.buttons & 1) === 1;
    if (!down) return; // the library also reports plain mouse movement
    if (d === null) {
      this.#dragged = true; // the library is panning from the background
      return;
    }
    const p = this.#mouse(event);
    if (p === null) return;
    if (!d.moved && Math.hypot(p.x - d.x, p.y - d.y) < CytoscapeRenderer.DRAG_PIXELS) return;
    d.moved = true;
    this.#dragged = true;
    this.#cy.panBy({ x: p.x - d.x, y: p.y - d.y });
    d.x = p.x;
    d.y = p.y;
  }

  /**
   * Handle a click on a box: select it, or activate it on a double click.
   *
   * @param {object} event The Cytoscape event.
   */
  #tapped(event) {
    if (this.#dragged) return;
    const id = event.target.id();
    const now = Date.now();
    const oe = event.originalEvent;
    this.handlers.select(id, Boolean(oe && (oe.ctrlKey || oe.metaKey || oe.shiftKey)));
    if (this.#lastTap.id === id && now - this.#lastTap.time < CytoscapeRenderer.DOUBLE_CLICK_MS) {
      this.#lastTap = { id: null, time: 0 };
      this.handlers.activate(id);
    } else {
      this.#lastTap = { id, time: now };
    }
  }

  /**
   * Read a colour from the page's CSS variables.
   *
   * @param {string} name The variable's name, such as "--edge-calls".
   * @return {string} The value.
   */
  #css(name) {
    return getComputedStyle(this.#themeRoot).getPropertyValue(name).trim();
  }

  /**
   * Build the Cytoscape style sheet from the page's theme.
   *
   * @return {object[]} The style rules.
   */
  #style() {
    const c = (n) => this.#css(n);
    const edge = (category) => ({
      selector: `edge[category = "${category}"]`,
      style: {
        'line-color': c(`--edge-${category}`),
        'target-arrow-color': c(`--edge-${category}`),
      },
    });
    return [
      {
        selector: 'node',
        style: {
          shape: 'round-rectangle',
          width: 'data(width)',
          height: 'data(height)',
          label: 'data(label)',
          'font-size': 12,
          'font-family': 'system-ui, sans-serif',
          color: c('--ink'),
          'text-valign': 'center',
          'text-halign': 'center',
          'background-color': c('--node-type'),
          'border-width': 1,
          'border-color': c('--border'),
        },
      },
      { selector: 'node[kindClass = "scope"]', style: { 'background-color': c('--node-scope') } },
      {
        selector: 'node[kindClass = "callable"]',
        style: { 'background-color': c('--node-callable') },
      },
      {
        selector: 'node[kindClass = "variable"]',
        style: { 'background-color': c('--node-variable') },
      },
      {
        selector: ':parent',
        style: {
          padding: '14px',
          'text-valign': 'top',
          'text-margin-y': -2,
          'background-opacity': 0.55,
          'font-weight': 600,
        },
      },
      { selector: 'node[hidden > 0]', style: { 'border-width': 3, 'border-style': 'double' } },
      {
        selector: 'edge',
        style: {
          'curve-style': 'taxi',
          'taxi-direction': 'rightward',
          'taxi-turn': 24,
          'taxi-turn-min-distance': 8,
          width: 1.5,
          'overlay-padding': 5, // a wider target to click
          'target-arrow-shape': 'triangle',
          'arrow-scale': 0.9,
          opacity: 0.85,
        },
      },
      edge('structure'),
      edge('behaviour'),
      edge('ownership'),
      edge('data'),
      { selector: 'edge:selected', style: { width: 3 } },
      { selector: 'edge[certainty != "exact"]', style: { 'line-style': 'dashed' } },
      { selector: 'node.lit', style: { 'border-color': c('--accent'), 'border-width': 2 } },
      {
        selector: 'edge.lit',
        style: { width: 3, opacity: 1, 'z-index': 20, 'z-index-compare': 'manual' },
      },
      { selector: 'node.faded', style: { opacity: 0.75 } },
      { selector: 'edge.faded', style: { opacity: 0.55 } },
      { selector: ':selected', style: { 'border-color': c('--accent'), 'border-width': 3 } },
    ];
  }

  /**
   * Draw a view. Boxes that were already on screen glide to their new places.
   *
   * @param {View} view The view.
   * @param {Layout} layout Where every box goes.
   * @param {Selection} selection The selected entities.
   * @param {boolean} fit Whether to fit the whole view on screen afterwards.
   */
  render(view, layout, selection, fit) {
    const cy = this.#cy;
    const before = new Map();
    cy.nodes().forEach((n) => before.set(n.id(), { ...n.position() }));
    const viewport = { zoom: cy.zoom(), pan: { ...cy.pan() } };
    cy.stop();
    cy.batch(() => {
      cy.elements().remove();
      const elements = [];
      for (const node of view.nodes.values()) {
        const b = layout.boxes.get(node.id);
        elements.push({
          group: 'nodes',
          data: {
            id: node.id,
            label: node.label,
            width: b.width,
            height: b.height,
            hidden: node.hidden,
            kindClass: node.kindClass,
            parent: node.parent?.id,
          },
          position: { x: b.x + b.width / 2, y: b.y + b.height / 2 },
        });
      }
      for (const e of view.edges) {
        elements.push({
          group: 'edges',
          data: {
            id: e.id,
            source: e.from.id,
            target: e.to.id,
            kind: e.kind,
            category: e.category,
            weight: e.weight,
            certainty: e.certainty,
          },
        });
      }
      cy.add(elements);
      this.#route(view, layout);
      if (layout.edgeStyle === 'curved') cy.edges().style('curve-style', 'bezier');
    });
    // Fit while the boxes are at their final places; the animation starts from the old view.
    let target = null;
    if (fit || before.size === 0 || !this.#allVisible()) {
      cy.fit(undefined, 30);
      target = { zoom: cy.zoom(), pan: { ...cy.pan() } };
    }
    if (this.#animationMs > 0 && before.size > 0 && view.nodes.size < CytoscapeRenderer.ANIMATE_BELOW)
      this.#animate(layout, before, viewport, target);
    this.select(selection);
  }

  /**
   * Give each edge the route the layout found for it.
   *
   * @param {View} view The view.
   * @param {Layout} layout The layout, with its routes.
   */
  #route(view, layout) {
    const cy = this.#cy;
    for (const e of view.edges) {
      const points = layout.routes.get(e.id);
      if (!points || points.length < 2) continue;
      const edge = cy.getElementById(e.id);
      const a = edge.source().position();
      const b = edge.target().position();
      // A route without bends still needs one, or Cytoscape ignores its endpoints.
      const bends = points.slice(1, -1);
      if (bends.length === 0) {
        const [p, q] = [points[0], points[points.length - 1]];
        bends.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      }
      const seg = EdgeRoute.segments(a, b, bends);
      if (seg === null) continue;
      edge.style({
        'curve-style': 'segments',
        'edge-distances': 'node-position',
        'segment-weights': seg.weights,
        'segment-distances': seg.distances,
        'source-endpoint': EdgeRoute.endpoint(a, points[0]),
        'target-endpoint': EdgeRoute.endpoint(b, points[points.length - 1]),
      });
    }
  }

  /**
   * Move from the previous picture to the new one: boxes glide to their new
   * places, new boxes fade in, the viewport follows when it has to move, and
   * edges that have routes fixed to the final layout fade in once the boxes
   * have settled.
   *
   * @param {Layout} layout The layout that was just drawn.
   * @param {Map<string, {x: number, y: number}>} before Where each box was.
   * @param {{zoom: number, pan: {x: number, y: number}}} viewport The viewport
   * before the change.
   * @param {?{zoom: number, pan: {x: number, y: number}}} target The viewport
   * after the change, or null when it stays where it was.
   */
  #animate(layout, before, viewport, target) {
    const cy = this.#cy;
    const ms = this.#animationMs;
    const options = { duration: ms, easing: 'ease-out' };
    if (target !== null) {
      cy.viewport(viewport);
      cy.animate({ zoom: target.zoom, pan: target.pan }, options);
    }
    cy.nodes().forEach((n) => {
      if (before.has(n.id())) {
        if (n.isParent()) return; // a box follows what is inside it
        const to = { ...n.position() };
        n.position(before.get(n.id()));
        n.animate({ position: to }, options);
      } else {
        n.style('opacity', 0);
        n.animate({ style: { opacity: 1 } }, { ...options, complete: () => n.removeStyle('opacity') });
      }
    });
    if (layout.routes.size > 0) {
      cy.edges().forEach((e) => {
        if (!layout.routes.has(e.id())) return;
        e.style('opacity', 0);
        e.delay(ms).animate(
          { style: { opacity: 0.85 } },
          { duration: ms / 2, complete: () => e.removeStyle('opacity') },
        );
      });
    }
  }

  /**
   * Whether everything drawn is inside the visible area. The viewport is kept
   * as the user left it unless something would fall outside it.
   *
   * @return {boolean} True when the whole drawing is on screen.
   */
  #allVisible() {
    const bb = this.#cy.elements().boundingBox();
    const ext = this.#cy.extent();
    return bb.x1 >= ext.x1 && bb.x2 <= ext.x2 && bb.y1 >= ext.y1 && bb.y2 <= ext.y2;
  }

  /**
   * Mark which entities are selected.
   *
   * @param {Selection} selection The selected entities.
   */
  select(selection) {
    this.#cy.elements().unselect();
    for (const id of selection.ids) this.#cy.getElementById(id).select();
  }

  /**
   * Fit the whole view on screen.
   */
  fit() {
    this.#cy.animate({ fit: { padding: 30 } }, { duration: 200 });
  }

  /**
   * Zoom in or out around the middle of the picture.
   *
   * @param {number} factor Above 1 zooms in, below 1 zooms out.
   */
  zoomBy(factor) {
    const cy = this.#cy;
    const level = Math.min(cy.maxZoom(), Math.max(cy.minZoom(), cy.zoom() * factor));
    cy.animate(
      { zoom: { level, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } } },
      { duration: 120 },
    );
  }

  /**
   * Slide the picture across the screen.
   *
   * @param {number} dx Pixels to the right; negative moves it left.
   * @param {number} dy Pixels down; negative moves it up.
   */
  panBy(dx, dy) {
    this.#cy.panBy({ x: dx, y: dy });
  }

  /**
   * Move the view so an entity is in the middle.
   *
   * @param {string} id The entity's id.
   */
  centerOn(id) {
    const el = this.#cy.getElementById(id);
    if (el.nonempty()) this.#cy.animate({ center: { eles: el } }, { duration: 200 });
  }

  /**
   * Redo the styling from the page's theme.
   */
  restyle() {
    this.#cy.style(this.#style());
  }
}
