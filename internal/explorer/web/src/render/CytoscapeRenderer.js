import { BoxPainter } from './BoxPainter.js';
import { EdgeRoute } from './EdgeRoute.js';
import { RelationStyle } from './RelationStyle.js';
import { WheelGestures } from './WheelGestures.js';
import { Renderer } from './Renderer.js';
import { FocusDefaults } from '../state/FocusDefaults.js';

/**
 * Draws views with Cytoscape.js: nested boxes with orthogonal edges, pan and
 * zoom, and clicks reported to the handlers. Colours come from the page's CSS
 * variables, so the page's theme decides how it looks.
 *
 * Every box is drawn exactly where and as big as the layout says. Cytoscape's
 * own nesting would size a box around its contents, so boxes are not nested
 * in Cytoscape: a box is stacked above the box containing it instead, and
 * its picture, painted from the notation's figure, is its background.
 */
export class CytoscapeRenderer extends Renderer {
  /** How long a double click may take, in milliseconds. @type {number} */
  static DOUBLE_CLICK_MS = 320;

  /** Views with this many boxes or more change without animation, to stay fast. @type {number} */
  static ANIMATE_BELOW = 250;

  /** How much a box pulled into a focus fades for each hop past the first. @type {number} */
  static FADE_PER_HOP = 0.08;

  /** The faintest a box pulled into a focus gets. @type {number} */
  static FADE_FLOOR = 0.76;

  /** The smallest size, on screen, at which hop badges are still drawn. @type {number} */
  static BADGE_MIN_PX = 7;

  /** The size of the text of hop badges. @type {number} */
  static BADGE_FONT = 11;

  /** The font of hop badges. @type {string} */
  static BADGE_FAMILY = 'system-ui, sans-serif';

  /** The room round the text of a hop badge, and between it and the box's sides. @type {number} */
  static BADGE_PAD = 3;

  /** The share of a focused box's badge, at each end, that steps its depth down or up. @type {number} */
  static STEP_SHARE = 0.34;

  /** Measures the text of badges; made on first use. @type {?CanvasRenderingContext2D} */
  #measure = null;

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

  /** Decides what each box looks like. @type {UmlNotation} */
  #notation;

  /** Paints the boxes' pictures. @type {BoxPainter} */
  #painter = new BoxPainter();

  /** The box containing each box drawn, by id; null at the top level. @type {Map<string, ?string>} */
  #parents = new Map();

  /** The view and layout drawn last, to repaint when the theme changes. @type {?{view: View, layout: Layout}} */
  #last = null;

  /** The most fitting a view on screen may zoom in. @type {number} */
  #fitZoom;

  /** The glow behind each box that has one, by id; kept across redraws. @type {Map<string, {colour: string, opacity: number}>} */
  #underlays = new Map();

  /**
   * Create a renderer.
   *
   * @param {Function} cytoscape The cytoscape function from the library.
   * @param {Element} container The element to draw in.
   * @param {Element} themeRoot The element whose CSS variables set the colours.
   * @param {RendererHandlers} handlers What to call when the user acts.
   * @param {UmlNotation} notation Decides what each box looks like.
   * @param {number} [animationMs] How long changes take to animate, in
   * milliseconds; 0 turns animation off.
   * @param {?WheelGestures} [gestures] Decides whether scrolling zooms or
   * pans; null leaves the wheel to Cytoscape, which zooms.
   * @param {number} [fitZoom] The most fitting a view on screen may zoom in,
   * so a small view is not blown up; by default as far as zoom goes.
   */
  constructor(cytoscape, container, themeRoot, handlers, notation, animationMs = 450, gestures = null, fitZoom = Infinity) {
    super(handlers);
    this.#fitZoom = fitZoom;
    if (gestures !== null) gestures.listen(container, () => this.#cy);
    this.#notation = notation;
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
    this.#cy.on('mouseover', 'edge', (e) => {
      const oe = e.originalEvent;
      if (oe) this.handlers.hover?.(e.target.id(), oe.clientX, oe.clientY);
    });
    this.#cy.on('mouseout', 'edge', () => this.handlers.hover?.(null, 0, 0));
    // A box in or near a focus says why it is there.
    this.#cy.on('mouseover', 'node', (e) => (container.title = e.target.data('why') ?? ''));
    this.#cy.on('mouseout', 'node', () => (container.title = ''));
    // The library reports nothing once the pointer has left the picture.
    container.addEventListener('mouseleave', () => this.handlers.hover?.(null, 0, 0));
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
      const holders = new Set();
      for (const n of ends.union(selected).nodes())
        for (let p = this.#parents.get(n.id()); p; p = this.#parents.get(p)) holders.add(p);
      const keep = lines
        .union(ends)
        .union(selected)
        .union(cy.nodes().filter((n) => holders.has(n.id())));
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
   * Whether a click on a box landed on its inside view's mark.
   *
   * @param {object} event The Cytoscape event.
   * @return {boolean} True when the box has a mark and the click is on it.
   */
  #onMark(event) {
    const node = this.#last?.view.node(event.target.id());
    if (!node || !event.position) return false;
    const n = event.target;
    const p = n.position();
    const left = p.x - n.width() / 2;
    const top = p.y - n.height() / 2;
    return this.#notation.markAt(node, event.position.x - left, event.position.y - top, n.width());
  }

  /**
   * Handle a click on a box: select it, or activate it on a double click,
   * or open its inside view when the click is on the box's mark.
   *
   * @param {object} event The Cytoscape event.
   */
  #tapped(event) {
    if (this.#dragged) return;
    const id = event.target.id();
    const step = this.#onStepper(event);
    if (step !== 0) {
      this.#lastTap = { id: null, time: 0 };
      this.handlers.depth?.(id, step);
      return;
    }
    if (this.#onMark(event)) {
      this.handlers.inside?.(id);
      return;
    }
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
    const line = (selector, style) => ({
      selector,
      style: {
        'line-color': c(style.colour),
        'target-arrow-color': c(style.colour),
        'source-arrow-color': c(style.colour),
        'line-style': style.line,
        'line-dash-pattern': style.line === 'dotted' ? [1.5, 3] : [6, 3],
        'source-arrow-shape': style.source,
        'source-arrow-fill': style.sourceFill,
        'target-arrow-shape': style.target,
        'target-arrow-fill': style.targetFill,
      },
    });
    return [
      {
        selector: 'node',
        style: {
          shape: 'rectangle',
          label: '',
          'background-opacity': 0,
          'background-image': 'data(image)',
          'background-fit': 'none',
          'background-width': '100%',
          'background-height': '100%',
          'background-clip': 'none',
          'border-width': 0,
          'border-color': c('--accent'),
          'z-index-compare': 'manual',
          'z-index': 'data(z)',
          'overlay-opacity': 0,
        },
      },
      {
        selector: 'edge',
        style: {
          'curve-style': 'taxi',
          'taxi-direction': 'rightward',
          'taxi-turn': 24,
          'taxi-turn-min-distance': 8,
          width: 1.5,
          'overlay-padding': 5, // a wider target to click
          'arrow-scale': 1.1,
          opacity: 0.9,
          'z-index-compare': 'manual',
          'z-index': 10000,
        },
      },
      ...['structure', 'behaviour', 'ownership', 'data', 'other'].map((category) =>
        line(`edge[category = "${category}"]`, RelationStyle.of('', category)),
      ),
      ...RelationStyle.kinds.map((kind) => line(`edge[kind = "${kind}"]`, RelationStyle.of(kind, ''))),
      { selector: 'edge[certainty != "exact"]', style: { opacity: 0.4 } },
      {
        selector: 'node[underColour]',
        style: {
          'underlay-color': 'data(underColour)',
          'underlay-opacity': 'data(underOpacity)',
          'underlay-padding': 5,
          'underlay-shape': 'round-rectangle',
        },
      },
      { selector: 'edge:selected', style: { width: 3 } },
      {
        selector: 'node.lit',
        style: {
          'underlay-color': c('--accent'),
          'underlay-opacity': 0.16,
          'underlay-padding': 1,
          'underlay-shape': 'rectangle',
        },
      },
      {
        selector: 'edge.lit',
        style: { width: 3, opacity: 1, 'z-index': 10001 },
      },
      { selector: 'node[fade]', style: { opacity: 'data(fade)' } },
      {
        selector: 'node[badge]',
        style: {
          label: 'data(badge)',
          'font-size': CytoscapeRenderer.BADGE_FONT,
          'font-family': CytoscapeRenderer.BADGE_FAMILY,
          'font-weight': 'bold',
          color: c('--accent'),
          'text-valign': 'top',
          'text-halign': 'center',
          'text-margin-x': 'data(badgeX)',
          'text-margin-y': 'data(badgeY)',
          'text-background-color': c('--panel'),
          'text-background-opacity': 1,
          'text-background-shape': 'round-rectangle',
          'text-background-padding': CytoscapeRenderer.BADGE_PAD - 1,
          'text-border-width': 1,
          'text-border-color': c('--accent'),
          'text-border-opacity': 1,
          'min-zoomed-font-size': CytoscapeRenderer.BADGE_MIN_PX,
        },
      },
      {
        selector: 'node[?focal]',
        style: {
          'border-width': 3,
          'border-color': c('--focus'),
          color: c('--focus-ink'),
          'text-background-color': c('--focus'),
          'text-border-color': c('--focus-ink'),
        },
      },
      {
        selector: 'node.spot',
        style: {
          'underlay-color': c('--accent'),
          'underlay-opacity': 0.35,
          'underlay-padding': 6,
          'underlay-shape': 'round-rectangle',
        },
      },
      { selector: 'node.faded', style: { opacity: 0.75 } },
      { selector: 'edge.faded', style: { opacity: 0.55 } },
      {
        selector: 'node:selected',
        style: {
          'border-width': 2,
          'underlay-color': c('--accent'),
          'underlay-opacity': 0.25,
          'underlay-padding': 4,
          'underlay-shape': 'round-rectangle',
        },
      },
    ];
  }

  /**
   * The colours boxes are painted in, from the page's theme.
   *
   * @return {Palette} The colours.
   */
  #palette() {
    const c = (n) => this.#css(n);
    return {
      ink: c('--ink'),
      muted: c('--muted'),
      border: c('--box-border') || c('--border'),
      warn: c('--warn'),
      accent: c('--accent'),
      fills: {
        scope: c('--node-scope'),
        type: c('--node-type'),
        callable: c('--node-callable'),
        variable: c('--node-variable'),
        other: c('--node-type'),
      },
    };
  }

  /**
   * The picture of a box.
   *
   * @param {ViewNode} node The box.
   * @param {{width: number, height: number}} box Its size.
   * @param {Palette} palette The colours.
   * @return {string} A data URL of the picture.
   */
  #picture(node, box, palette) {
    return this.#painter.paint(this.#notation.figure(node, box.width, box.height), box.width, box.height, palette);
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
    cy.nodes().forEach((n) => before.set(n.id(), { ...n.position(), width: n.width(), height: n.height() }));
    this.#last = { view, layout };
    this.#parents = new Map([...view.nodes.values()].map((n) => [n.id, n.parent?.id ?? null]));
    const palette = this.#palette();
    const depth = (n) => (n.parent === null ? 0 : 1 + depth(n.parent));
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
            hidden: node.hidden,
            kindClass: node.kindClass,
            z: depth(node),
            image: this.#picture(node, b, palette),
            ...this.#focusData(view.reach, node, b.width),
          },
          style: { width: b.width, height: b.height },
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
      this.#applyUnderlays();
      this.#route(view, layout);
      if (layout.edgeStyle === 'curved') cy.edges().style('curve-style', 'bezier');
    });
    // Fit while the boxes are at their final places; the animation starts from the old view.
    let target = null;
    if (fit || before.size === 0 || !this.#allVisible()) {
      cy.fit(undefined, 30);
      this.#limitFit();
      target = { zoom: cy.zoom(), pan: { ...cy.pan() } };
    }
    if (this.#animationMs > 0 && before.size > 0 && view.nodes.size < CytoscapeRenderer.ANIMATE_BELOW)
      this.#animate(layout, before, viewport, target);
    this.select(selection);
  }

  /**
   * What a box shows about the focus. A focused box is outlined and carries
   * a stepper with its depth, "− ◎ 2 +"; a box pulled in carries how many
   * hops away it is and fades a little more the further it is; both explain
   * themselves when hovered. The badge sits inside the top-right corner,
   * beside the inside view's mark when the box has one.
   *
   * @param {FocusReach} reach How the focus reached each entity.
   * @param {ViewNode} node The box.
   * @param {number} width The box's width.
   * @return {object} The data to add to the box: focal, badge, its place
   * (badgeX, badgeY) and width (badgeW), fade and why, each only when it
   * applies.
   */
  #focusData(reach, node, width) {
    const data = {};
    const id = node.id;
    const why = reach.note(id);
    if (why !== null) data.why = why;
    const depth = reach.depthOf(id);
    const hops = reach.of(id)?.hops ?? 0;
    if (depth !== null) {
      data.focal = true;
      data.badge = `−  ◎ ${FocusDefaults.label(depth)}  +`;
    } else if (hops > 0) {
      data.badge = String(hops);
      data.fade = Math.max(CytoscapeRenderer.FADE_FLOOR, 1 - (hops - 1) * CytoscapeRenderer.FADE_PER_HOP);
    }
    if (data.badge !== undefined) {
      const pad = CytoscapeRenderer.BADGE_PAD;
      const w = this.#textWidth(data.badge) + 2 * pad;
      const room = this.#notation.markRoom(node);
      data.badgeW = w;
      data.badgeX = width / 2 - room - pad - w / 2;
      data.badgeY = CytoscapeRenderer.BADGE_FONT + 2 * pad + 1;
    }
    return data;
  }

  /**
   * How wide a badge's text is.
   *
   * @param {string} text The text.
   * @return {number} The width in pixels.
   */
  #textWidth(text) {
    if (this.#measure === null) {
      this.#measure = document.createElement('canvas').getContext('2d');
      this.#measure.font = `bold ${CytoscapeRenderer.BADGE_FONT}px ${CytoscapeRenderer.BADGE_FAMILY}`;
    }
    return this.#measure.measureText(text).width;
  }

  /**
   * Which end of a focused box's depth stepper a click landed on.
   *
   * @param {object} event The Cytoscape event.
   * @return {number} -1 for fewer hops, +1 for more, 0 when the click is not
   * on either end or the stepper is too small to see.
   */
  #onStepper(event) {
    const n = event.target;
    if (!n.data('focal') || !event.position) return 0;
    if (this.#cy.zoom() * CytoscapeRenderer.BADGE_FONT < CytoscapeRenderer.BADGE_MIN_PX) return 0;
    const p = n.position();
    const w = n.data('badgeW');
    const left = p.x + n.data('badgeX') - w / 2;
    const top = p.y - n.height() / 2 + CytoscapeRenderer.BADGE_PAD;
    const x = (event.position.x - left) / w;
    const y = event.position.y - top;
    if (y < -2 || y > CytoscapeRenderer.BADGE_FONT + 2 * CytoscapeRenderer.BADGE_PAD + 2) return 0;
    if (x >= -0.05 && x <= CytoscapeRenderer.STEP_SHARE) return -1;
    if (x >= 1 - CytoscapeRenderer.STEP_SHARE && x <= 1.05) return 1;
    return 0;
  }

  /**
   * Light some boxes up while the pointer is over something that stands for
   * them elsewhere on the page.
   *
   * @param {?Set<string>} ids The boxes' ids, or null to put them back.
   */
  spot(ids) {
    const cy = this.#cy;
    cy.batch(() => {
      cy.nodes('.spot').removeClass('spot');
      if (ids !== null) cy.nodes().filter((n) => ids.has(n.id())).addClass('spot');
    });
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
   * @param {Map<string, {x: number, y: number, width: number, height: number}>}
   * before Where each box was, and its size.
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
      const was = before.get(n.id());
      if (was) {
        const to = { ...n.position() };
        const size = { width: n.width(), height: n.height() };
        n.position({ x: was.x, y: was.y });
        if (was.width !== size.width || was.height !== size.height) {
          n.style({ width: was.width, height: was.height });
          n.animate({ position: to, style: size }, options);
        } else {
          n.animate({ position: to }, options);
        }
      } else {
        n.style('opacity', 0);
        n.animate({ style: { opacity: 1 } }, { ...options, complete: () => n.removeStyle('opacity') });
      }
    });
    if (layout.routes.size > 0) {
      cy.edges().forEach((e) => {
        if (!layout.routes.has(e.id())) return;
        const opacity = e.numericStyle('opacity');
        e.style('opacity', 0);
        e.delay(ms).animate(
          { style: { opacity } },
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
   * Put a coloured glow behind some boxes, such as to show groups or how
   * busy each box is. It stays until replaced, through redraws.
   *
   * @param {?Map<string, {colour: string, opacity: number}>} glows The glow
   * of each box, by id, with a CSS colour or the name of a CSS variable such
   * as "--warn"; null or empty for none.
   */
  underlay(glows) {
    this.#underlays = glows ?? new Map();
    this.#cy.batch(() => this.#applyUnderlays());
  }

  /**
   * Give the boxes drawn their glows.
   */
  #applyUnderlays() {
    this.#cy.nodes().forEach((n) => {
      const glow = this.#underlays.get(n.id());
      if (glow === undefined) {
        // Removed data does not restyle the box, so no glow is a clear one.
        n.data({ underColour: '#000000', underOpacity: 0 });
        return;
      }
      const colour = glow.colour.startsWith('--') ? this.#css(glow.colour) : glow.colour;
      n.data({ underColour: colour, underOpacity: glow.opacity });
    });
  }

  /**
   * A picture of the whole view, as it looks now.
   *
   * @return {Promise<Blob>} A PNG image at twice the screen's scale.
   */
  image() {
    return this.#cy.png({ output: 'blob-promise', full: true, scale: 2, bg: this.#css('--bg') || '#ffffff' });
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
   * Zoom back out to the most a fit may zoom in, keeping the picture centred.
   */
  #limitFit() {
    const cy = this.#cy;
    if (cy.zoom() <= this.#fitZoom) return;
    cy.zoom(this.#fitZoom);
    cy.center();
  }

  /**
   * Fit the whole view on screen.
   */
  fit() {
    const cy = this.#cy;
    if (this.#fitZoom === Infinity) return void cy.animate({ fit: { padding: 30 } }, { duration: 200 });
    const viewport = { zoom: cy.zoom(), pan: { ...cy.pan() } };
    cy.fit(undefined, 30);
    this.#limitFit();
    const target = { zoom: cy.zoom(), pan: { ...cy.pan() } };
    cy.viewport(viewport);
    cy.animate(target, { duration: 200 });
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
    this.#cy.batch(() => this.#applyUnderlays());
    if (this.#last === null) return;
    const palette = this.#palette();
    const { view, layout } = this.#last;
    this.#cy.batch(() => {
      for (const node of view.nodes.values()) {
        const b = layout.boxes.get(node.id);
        const el = this.#cy.getElementById(node.id);
        if (b && el.nonempty()) el.data('image', this.#picture(node, b, palette));
      }
    });
  }
}
