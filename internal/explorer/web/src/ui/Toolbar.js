import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { SearchBox } from './SearchBox.js';
import { WheelGestures } from '../render/WheelGestures.js';
import { IconSwitch } from './IconSwitch.js';
import { Ribbon } from './Ribbon.js';
import { FilterPanel } from './FilterPanel.js';
import { ReplaceRecipeCommand } from '../state/ReplaceRecipeCommand.js';
import { Recipe } from '../recipe/Recipe.js';

/**
 * The bar across the top. It holds what decides how the picture is looked at,
 * as opposed to what is in it: the sidebar toggle, the search box, fitting
 * and layout, the filters, the mouse or trackpad switch, and Reset, Share and
 * Help. Zooming is by wheel, pinch or keys, so it has no buttons.
 */
export class Toolbar extends Component {
  /** The picture, for fitting, laying out and revealing. @type {Canvas} */
  #canvas;

  /** Chooses which layout engine is used. @type {LayoutSwitcher} */
  #layouts;

  /** Shows or hides the sidebar. @type {function(): void} */
  #toggleSidebar;

  /** Decides what scrolling over the picture does, or null. @type {?WheelGestures} */
  #gestures;

  /** The band of filters the filter button opens. @type {HTMLElement} */
  #filters;

  /** Remembers whether the filters are open, or null. @type {?Storage} */
  #storage;

  /** Opens the help. @type {function(): void} */
  #help;

  /** Copies the view's link and says so. @type {function(): void} */
  #share;

  /** Saves a picture of the view, or null when it cannot. @type {?function(): void} */
  #exportImage;

  /** The views saved under a name, or null for none. @type {?SavedViews} */
  #saved;

  /** The filter button, marked when a filter is changed. @type {?HTMLButtonElement} */
  #filterButton = null;

  /** The reset button, disabled when there is nothing to reset. @type {?HTMLButtonElement} */
  #resetButton = null;

  /**
   * Create the toolbar.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {{canvas: Canvas, layouts: LayoutSwitcher, toggleSidebar: function(): void, filters: HTMLElement, storage: ?Storage, help: function(): void, share: function(): void, exportImage: ?function(): void, saved: ?SavedViews, gestures: ?WheelGestures}} parts
   * What the toolbar works with: canvas, the picture; layouts, which chooses
   * the layout engine; toggleSidebar, which shows or hides the sidebar;
   * filters, the band of filters under the toolbar, which the filter button
   * opens and shuts; storage, which remembers whether the filters are open;
   * help, which opens the help; share, which copies the view's link;
   * exportImage, which saves a picture of the view; saved, the views saved
   * under a name; and gestures, which decides what scrolling does (null leaves out the mouse
   * or trackpad switch).
   */
  constructor(root, store, bus, parts) {
    super(root, store, bus);
    this.#canvas = parts.canvas;
    this.#layouts = parts.layouts;
    this.#toggleSidebar = parts.toggleSidebar;
    this.#filters = parts.filters;
    this.#help = parts.help;
    this.#share = parts.share;
    this.#exportImage = parts.exportImage ?? null;
    this.#saved = parts.saved ?? null;
    this.#gestures = parts.gestures ?? null;
    this.#storage = parts.storage ?? null;
  }

  /**
   * Mark the filter button and enable Reset to match the recipe.
   *
   * @param {{recipe?: boolean}} change What changed.
   */
  update(change) {
    if (change.recipe) this.#mark();
  }

  /**
   * Draw the toolbar.
   */
  render() {
    Dom.clear(this.root);
    const holder = Dom.el('div', { class: 'search' });
    new SearchBox(holder, this.store, this.bus, (id) => this.#canvas.reveal(id)).mount();
    this.#filterButton = this.#iconButton('filter', 'Filters: which lines and members are drawn');
    new Ribbon(this.#filters, this.#filterButton, this.#storage);
    this.#resetButton = this.#iconButton('home', 'Reset: the starting view, with the default filters', () =>
      this.bus.execute(new ReplaceRecipeCommand(Recipe.empty())),
    );
    Dom.append(
      this.root,
      Dom.el('button', {
        text: '☰',
        attrs: { 'aria-label': 'Toggle the sidebar' },
        on: { click: this.#toggleSidebar },
      }),
      Dom.el('strong', { class: 'title', text: 'Code explorer' }),
      holder,
      this.#resetButton,
      this.#iconButton('relayout', 'Re-layout: arrange the picture afresh', () => this.#canvas.relayout()),
      this.#iconButton('fit', 'Fit: show the whole picture (0)', () => this.#canvas.fit()),
      this.#filterButton,
      this.#saved ? this.#savedButton() : null,
      this.#iconButton('share', 'Share: copy a link to this view', this.#share),
      this.#exportImage ? this.#iconButton('export', 'Save a picture of the view (PNG)', this.#exportImage) : null,
      this.#iconButton('help', 'Help (?)', this.#help),
      Dom.el('span', { class: 'spacer' }),
      this.#gestures ? this.#deviceSwitch() : null,
      Dom.el(
        'select',
        {
          class: 'layout-choice',
          attrs: { 'aria-label': 'Layout', title: 'Layout: how the boxes are arranged' },
          on: {
            change: (e) => {
              this.#layouts.choose(e.target.value);
              this.#canvas.relayout();
            },
          },
        },
        ...this.#layouts.choices.map(({ id, label }) =>
          Dom.el('option', { value: id, text: label, selected: id === this.#layouts.current }),
        ),
      ),
    );
    this.#mark();
  }

  /**
   * The button that drops down the saved views.
   *
   * @return {HTMLButtonElement} The button.
   */
  #savedButton() {
    const button = this.#iconButton('bookmark', 'Saved views', () => this.#saved.toggle(button));
    button.setAttribute('aria-haspopup', 'dialog');
    return button;
  }

  /**
   * A toolbar button that shows an icon and names itself on hover.
   *
   * @param {string} icon The icon's name.
   * @param {string} label What it does.
   * @param {?function(): void} [onClick] What clicking does.
   * @return {HTMLButtonElement} The button.
   */
  #iconButton(icon, label, onClick = null) {
    return Dom.el(
      'button',
      {
        class: `tool ${icon}`,
        attrs: { type: 'button', 'aria-label': label, title: label },
        on: onClick ? { click: onClick } : {},
      },
      Dom.icon(icon),
    );
  }

  /**
   * Mark the filter button when a filter differs from its default, and
   * disable Reset when the view is already the starting one.
   */
  #mark() {
    if (!this.#filterButton) return;
    const recipe = this.store.recipe;
    const changed = FilterPanel.changed(recipe.settings);
    this.#filterButton.classList.toggle('changed', changed);
    this.#filterButton.setAttribute(
      'aria-label',
      changed ? 'Filters (changed): which lines and members are drawn' : 'Filters: which lines and members are drawn',
    );
    this.#resetButton.disabled = recipe.equals(Recipe.empty());
  }

  /**
   * The switch between a mouse and a trackpad: two icons, one pressed. With a
   * mouse the wheel zooms; with a trackpad two fingers pan. Pinching, or
   * Ctrl+scrolling, zooms with either.
   *
   * @return {HTMLElement} The switch.
   */
  #deviceSwitch() {
    const gestures = this.#gestures;
    const choices = WheelGestures.CHOICES.map(({ id, label }) => ({ id, label, icon: id }));
    const toggle = new IconSwitch('Scrolling: mouse or trackpad', choices, gestures.device, (id) => gestures.choose(id));
    gestures.onChange((device) => toggle.show(device));
    toggle.element.classList.add('device-switch');
    return toggle.element;
  }
}
