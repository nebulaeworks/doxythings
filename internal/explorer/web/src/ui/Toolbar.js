import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { SearchBox } from './SearchBox.js';

/**
 * The bar across the top: the sidebar toggle, the search box and the buttons
 * for fitting and re-laying out the picture.
 */
export class Toolbar extends Component {
  /** The picture, for fitting, laying out and revealing. @type {Canvas} */
  #canvas;

  /** Chooses which layout engine is used. @type {LayoutSwitcher} */
  #layouts;

  /** Shows or hides the sidebar. @type {function(): void} */
  #toggleSidebar;

  /**
   * Create the toolbar.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {Canvas} canvas The picture.
   * @param {function(): void} toggleSidebar Shows or hides the sidebar.
   * @param {LayoutSwitcher} layouts Chooses which layout engine is used.
   */
  constructor(root, store, bus, canvas, toggleSidebar, layouts) {
    super(root, store, bus);
    this.#layouts = layouts;
    this.#canvas = canvas;
    this.#toggleSidebar = toggleSidebar;
  }

  /**
   * Nothing in the toolbar depends on the state, so it ignores changes.
   */
  update() {}

  /**
   * Draw the toolbar.
   */
  render() {
    Dom.clear(this.root);
    const holder = Dom.el('div', { class: 'search' });
    new SearchBox(holder, this.store, this.bus, (id) => this.#canvas.reveal(id)).mount();
    this.root.append(
      Dom.el('button', {
        text: '☰',
        attrs: { 'aria-label': 'Toggle the sidebar' },
        on: { click: this.#toggleSidebar },
      }),
      Dom.el('strong', { class: 'title', text: 'Code explorer' }),
      holder,
      Dom.el('button', {
        text: '−',
        attrs: { 'aria-label': 'Zoom out', title: 'Zoom out (−)' },
        on: { click: () => this.#canvas.zoomBy(0.8) },
      }),
      Dom.el('button', {
        text: '+',
        attrs: { 'aria-label': 'Zoom in', title: 'Zoom in (+)' },
        on: { click: () => this.#canvas.zoomBy(1.25) },
      }),
      Dom.el('button', { text: 'Fit', on: { click: () => this.#canvas.fit() } }),
      Dom.el('button', { text: 'Re-layout', on: { click: () => this.#canvas.relayout() } }),
      Dom.el(
        'label',
        { class: 'layout-choice' },
        'Layout ',
        Dom.el(
          'select',
          {
            attrs: { 'aria-label': 'Layout' },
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
      ),
    );
  }
}
