import { ViewDeriver } from '../derive/ViewDeriver.js';

/**
 * Keeps the current view up to date: derives it from the graph and the recipe
 * whenever the recipe changes, and tells anyone who asked. Deriving is cheap,
 * so it happens synchronously.
 */
export class ViewService {
  /** The application state. @type {Store} */
  #store;

  /** Derives views. @type {ViewDeriver} */
  #deriver;

  /** The current view. @type {View} */
  #view;

  /** The functions to call when the view changes. @type {Set<function(View): void>} */
  #listeners = new Set();

  /**
   * Create the service and derive the first view.
   *
   * @param {Store} store The application state.
   * @param {ViewDeriver} [deriver] How to derive views.
   */
  constructor(store, deriver = new ViewDeriver()) {
    this.#store = store;
    this.#deriver = deriver;
    this.#view = deriver.derive(store.graph, store.recipe);
    store.subscribe((s, change) => {
      if (change.recipe) this.#refresh();
    });
  }

  /**
   * The current view.
   *
   * @return {View} The view.
   */
  get view() {
    return this.#view;
  }

  /**
   * Ask to be told when the view changes.
   *
   * @param {function(View): void} listener Called with the new view.
   * @return {function(): void} A function that cancels the subscription.
   */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Derive the view again and tell the listeners.
   */
  #refresh() {
    this.#view = this.#deriver.derive(this.#store.graph, this.#store.recipe);
    for (const listener of [...this.#listeners]) listener(this.#view);
  }
}
