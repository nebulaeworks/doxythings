import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { Recipe } from '../recipe/Recipe.js';
import { ReplaceRecipeCommand } from '../state/ReplaceRecipeCommand.js';

/**
 * Views the reader has saved under a name, to come back to: a list that
 * drops down from the toolbar, with a box to save the view on screen.
 * Opening one is a step, so Back returns to the view before it.
 *
 * Saved views are kept in the browser, apart for each explorer page, and are
 * the reader's own: links are for sharing a view.
 */
export class SavedViews extends Component {
  /** Where the saved views are kept, or null when they cannot be. @type {?Storage} */
  #storage;

  /** The key the views are kept under. @type {string} */
  #key;

  /** Shows a short message. @type {function(string): void} */
  #say;

  /**
   * Create the list.
   *
   * @param {HTMLElement} root The element it drops down in, a popover.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {?Storage} storage Where the views are kept.
   * @param {string} page Tells this explorer page from others, such as its
   * path, so each keeps its own views.
   * @param {function(string): void} [say] Shows a short message.
   */
  constructor(root, store, bus, storage, page, say = () => {}) {
    super(root, store, bus);
    this.#storage = storage;
    this.#key = `doxythings.saved:${page}`;
    this.#say = say;
  }

  /**
   * The saved views, by name, in the order saved.
   *
   * @return {Array<{name: string, recipe: object}>} The views.
   */
  get views() {
    try {
      const data = JSON.parse(this.#storage?.getItem(this.#key) ?? '[]');
      return Array.isArray(data) ? data.filter((v) => typeof v?.name === 'string' && v.recipe) : [];
    } catch {
      return [];
    }
  }

  /**
   * Keep the saved views.
   *
   * @param {Array<{name: string, recipe: object}>} views The views.
   * @return {boolean} False when they could not be kept.
   */
  #keep(views) {
    try {
      this.#storage?.setItem(this.#key, JSON.stringify(views));
      return this.#storage !== null;
    } catch {
      return false;
    }
  }

  /**
   * Save the view on screen under a name, replacing a view of that name.
   *
   * @param {string} name The name.
   */
  save(name) {
    const clean = name.trim();
    if (!clean) return;
    const views = this.views.filter((v) => v.name !== clean);
    views.push({ name: clean, recipe: this.store.recipe.toJSON() });
    if (this.#keep(views)) this.#say(`Saved “${clean}”`);
    else this.#say('This browser will not keep saved views.');
    this.render();
  }

  /**
   * Show a saved view, as a step Back can undo.
   *
   * @param {string} name The view's name.
   */
  show(name) {
    const view = this.views.find((v) => v.name === name);
    if (!view) return;
    try {
      this.bus.execute(new ReplaceRecipeCommand(Recipe.fromJSON(view.recipe)));
      this.root.hidePopover?.();
    } catch {
      this.#say(`“${name}” was saved by a version of the explorer that this one cannot read.`);
    }
  }

  /**
   * Forget a saved view.
   *
   * @param {string} name The view's name.
   */
  remove(name) {
    this.#keep(this.views.filter((v) => v.name !== name));
    this.render();
  }

  /**
   * Open or close the list under a button.
   *
   * @param {HTMLElement} anchor The button it drops down from.
   */
  toggle(anchor) {
    const box = anchor.getBoundingClientRect();
    this.root.style.top = `${box.bottom + 4}px`;
    this.root.style.left = `${Math.max(4, Math.min(box.left, window.innerWidth - 300))}px`;
    this.render();
    this.root.togglePopover();
    if (this.root.matches(':popover-open')) this.root.querySelector('input')?.focus();
  }

  /**
   * Draw the list and the box to save the view on screen.
   */
  render() {
    Dom.clear(this.root);
    const views = this.views;
    const input = Dom.el('input', {
      type: 'text',
      placeholder: 'Name this view',
      attrs: { 'aria-label': 'Name for the view on screen' },
    });
    this.root.append(
      Dom.el('h4', { text: 'Saved views' }),
      views.length === 0
        ? Dom.el('p', { class: 'muted', text: 'None yet. Saved views stay in this browser; share a link to pass one on.' })
        : Dom.el(
            'ul',
            { class: 'saved-list' },
            ...views.map((v) =>
              Dom.el(
                'li',
                {},
                Dom.el('button', { class: 'saved-name', text: v.name, on: { click: () => this.show(v.name) } }),
                Dom.el('button', {
                  class: 'saved-remove',
                  text: '×',
                  attrs: { 'aria-label': `Forget ${v.name}`, title: 'Forget it' },
                  on: { click: () => this.remove(v.name) },
                }),
              ),
            ),
          ),
      Dom.el(
        'form',
        {
          class: 'saved-new',
          on: {
            submit: (e) => {
              e.preventDefault();
              this.save(input.value);
            },
          },
        },
        input,
        Dom.el('button', { text: 'Save', attrs: { type: 'submit' } }),
      ),
    );
  }

  /**
   * The list only changes when it is used.
   */
  update() {}
}
