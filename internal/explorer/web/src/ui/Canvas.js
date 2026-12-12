import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { ConnectionFinder } from '../derive/ConnectionFinder.js';
import { Recipe } from '../recipe/Recipe.js';
import { ReplaceRecipeCommand } from '../state/ReplaceRecipeCommand.js';
import { Matcher } from '../recipe/Matcher.js';
import { ExpandRule } from '../recipe/ExpandRule.js';
import { CollapseRule } from '../recipe/CollapseRule.js';
import { FocusRule } from '../recipe/FocusRule.js';
import { AddRuleCommand } from '../state/AddRuleCommand.js';
import { RevealCommand } from '../state/RevealCommand.js';
import { SelectCommand } from '../state/SelectCommand.js';

/**
 * The picture of the view. When the view changes the canvas has it laid out,
 * hands the layout to the renderer, and turns what the user does to the
 * picture into commands.
 */
export class Canvas extends Component {
  /** How many edges make a view too dense to read. @type {number} */
  static DENSE_EDGES = 150;

  /** Provides the current view. @type {ViewService} */
  #views;

  /** Lays views out. @type {LayoutEngine} */
  #engine;

  /** Draws views. @type {Renderer} */
  #renderer;

  /** Opens the context menu. @type {ContextMenu} */
  #menu;

  /** The line that reports the size of the view. @type {HTMLElement} */
  #status;

  /** The line that warns about a dense view. @type {HTMLElement} */
  #warning;

  /** Whether some pair of selected boxes has no connection. @type {boolean} */
  #unconnected = false;

  /** Works out what to light up for the selection. @type {ConnectionFinder} */
  #finder = new ConnectionFinder();

  /** The banner that explains a view with no lines. @type {HTMLElement} */
  #notice;

  /** Identifies the latest layout request, so older ones are dropped. @type {number} */
  #request = 0;

  /** Whether to fit the view on screen after the next layout. @type {boolean} */
  #fitNext = true;

  /** The entity to centre on after the next layout, or null. @type {?string} */
  #centerNext = null;

  /** Whether the last view was narrowed to a neighbourhood. @type {boolean} */
  #wasFocused = false;

  /**
   * Create the canvas.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {ViewService} views The current view.
   * @param {LayoutEngine} engine Lays views out.
   * @param {function(HTMLElement, RendererHandlers): Renderer} makeRenderer
   * Creates the renderer for an element, given the handlers to call.
   * @param {ContextMenu} menu The context menu.
   */
  constructor(root, store, bus, views, engine, makeRenderer, menu) {
    super(root, store, bus);
    this.#views = views;
    this.#engine = engine;
    this.#menu = menu;
    const surface = Dom.el('div', { class: 'surface' });
    this.#status = Dom.el('span', { class: 'muted' });
    this.#warning = Dom.el('span', { class: 'warn', hidden: true });
    this.#notice = Dom.el(
      'div',
      { class: 'notice', hidden: true },
      Dom.el('span', { class: 'text' }),
      Dom.el('button', { text: 'Undo', on: { click: () => bus.undo() } }),
      Dom.el('button', {
        text: 'Reset',
        on: { click: () => bus.execute(new ReplaceRecipeCommand(Recipe.empty())) },
      }),
    );
    root.append(
      surface,
      this.#notice,
      Dom.el('div', { class: 'status' }, this.#status, this.#warning),
    );
    this.#renderer = makeRenderer(surface, {
      select: (id, additive) => bus.execute(new SelectCommand(id, additive ? 'toggle' : 'replace')),
      activate: (id) => this.#activate(id),
      context: (id, x, y) => this.#menu.open(id, x, y),
      background: () => bus.execute(new SelectCommand(null)),
    });
    root.tabIndex = 0;
    root.setAttribute(
      'aria-label',
      'Code graph. Arrow keys move, plus and minus zoom, 0 fits the view.',
    );
    root.addEventListener('keydown', (e) => {
      if (e.target === root) this.#key(e);
    });
    views.subscribe(() => this.render());
  }

  /**
   * Update the selection highlight; the view itself follows the recipe.
   *
   * @param {{recipe: boolean, selection: boolean}} change What changed.
   */
  update(change) {
    if (change.selection) {
      this.#renderer.select(this.store.selection);
      this.#highlight();
    }
  }

  /**
   * Show the warnings that go with the status line: a view too dense to read,
   * and selected boxes that have no connection.
   *
   * @param {View} view The current view.
   */
  #warn(view) {
    const notes = [];
    if (view.edges.length > Canvas.DENSE_EDGES)
      notes.push('Dense view: focus on an entity, exclude hubs or raise the minimum weight.');
    if (this.#unconnected)
      notes.push(
        `Some selected boxes are not connected within ${ConnectionFinder.MAX_HOPS} lines.`,
      );
    this.#warning.hidden = notes.length === 0;
    this.#warning.textContent = notes.length ? ` ${notes.join(' ')}` : '';
  }

  /**
   * Light up what connects the selected boxes, or put everything back to
   * normal when fewer than one is selected.
   */
  #highlight() {
    const view = this.#views.view;
    const found = this.#finder.find(view, this.store.selection.ids);
    this.#renderer.highlight(found.any ? found.edgeIds : null, found.nodeIds);
    this.#unconnected = found.hasUnconnected;
    this.#warn(view);
  }

  /**
   * Lay the current view out and draw it.
   *
   * @return {Promise<void>} Resolves once the view is drawn, or dropped
   * because a newer one superseded it.
   */
  async render() {
    const mine = ++this.#request;
    const view = this.#views.view;
    this.#status.textContent = 'Laying out…';
    const layout = await this.#engine.layout(view);
    if (mine !== this.#request) return;
    const fit = this.#fitNext || view.focused !== this.#wasFocused;
    this.#fitNext = false;
    this.#wasFocused = view.focused;
    this.#renderer.render(view, layout, this.store.selection, fit);
    this.#status.textContent = `${view.nodes.size} boxes · ${view.edges.length} edges · layout ${Math.round(layout.ms)} ms`;
    this.#highlight();
    this.#explain(view);
    if (this.#centerNext !== null && view.node(this.#centerNext) !== null) {
      this.#renderer.centerOn(this.#centerNext);
      this.#centerNext = null;
    }
  }

  /**
   * Say why the picture is empty or has no lines, when rules caused it, so
   * the user knows what to undo.
   *
   * @param {View} view The view just drawn.
   */
  #explain(view) {
    const changed = !this.store.recipe.equals(Recipe.empty());
    const nothing = view.nodes.size === 0;
    const noLines = view.edges.length === 0 && changed;
    this.#notice.hidden = !(nothing || noLines);
    this.#notice.querySelector('.text').textContent = nothing
      ? 'Nothing to show: the rules leave no entities.'
      : 'No lines in this view. Your rules or settings may hide the entities that relate, or switch off the relation kinds that join them.';
  }

  /**
   * Lay the view out again from scratch and fit it on screen.
   */
  relayout() {
    this.#fitNext = true;
    this.render();
  }

  /**
   * Fit the whole view on screen.
   */
  fit() {
    this.#renderer.fit();
  }

  /**
   * Zoom in or out.
   *
   * @param {number} factor Above 1 zooms in, below 1 zooms out.
   */
  zoomBy(factor) {
    this.#renderer.zoomBy(factor);
  }

  /**
   * Handle the keys that move around the picture when it has the focus: plus
   * and minus zoom, zero fits, the arrow keys pan (further with Shift).
   *
   * @param {KeyboardEvent} event The key event.
   */
  #key(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.shiftKey ? 240 : 80;
    const moves = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    if (event.key in moves) this.#renderer.panBy(...moves[event.key]);
    else if (event.key === '+' || event.key === '=') this.zoomBy(1.25);
    else if (event.key === '-' || event.key === '_') this.zoomBy(0.8);
    else if (event.key === '0') this.fit();
    else return;
    event.preventDefault();
  }

  /**
   * Redo the styling, for example after the colour scheme changed.
   */
  restyle() {
    this.#renderer.restyle();
  }

  /**
   * Make an entity visible, select it, and bring it to the middle.
   *
   * @param {string} id The entity's id.
   */
  reveal(id) {
    this.bus.execute(new RevealCommand(id, this.#views.view));
    this.bus.execute(new SelectCommand(id));
    if (this.#views.view.node(id) !== null) this.#renderer.centerOn(id);
    else this.#centerNext = id;
  }

  /**
   * Handle a double click: open a box that does not show everything directly
   * inside it, close one that does, and focus on one that has no contents.
   * Only what is directly inside counts: an open namespace nearly always has
   * something hidden further down, inside its classes, and that must not stop
   * it closing.
   *
   * @param {string} id The entity's id.
   */
  #activate(id) {
    const view = this.#views.view;
    const node = view.node(id);
    if (node === null) return;
    const where = new Matcher({ qname: node.entity.qname });
    const closedInside = this.store.graph
      .childrenOf(node.entity)
      .some((c) => view.node(c.id) === null && view.hiddenReason(c) === null);
    if (closedInside) this.bus.execute(new AddRuleCommand(new ExpandRule(where, 1)));
    else if (node.children.length > 0)
      this.bus.execute(new AddRuleCommand(new CollapseRule(where)));
    else this.bus.execute(new AddRuleCommand(new FocusRule(where, null, 'both', 1)));
  }
}
