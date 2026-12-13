import { Selection } from './Selection.js';

/**
 * Everything that makes up the application's state: the graph, which never
 * changes, the recipe that decides the view, and the selection. Components
 * read the store and subscribe to it; only commands change it.
 */
export class Store {
  /** The graph being explored. @type {Graph} */
  #graph;

  /** The recipe that decides the view. @type {Recipe} */
  #recipe;

  /** The selected entities. @type {Selection} */
  #selection = Selection.empty();

  /** The functions to call when the state changes. @type {Set<function(Store, {recipe: boolean, selection: boolean}): void>} */
  #listeners = new Set();

  /**
   * Create a store.
   *
   * @param {Graph} graph The graph being explored.
   * @param {Recipe} recipe The starting recipe.
   */
  constructor(graph, recipe) {
    this.#graph = graph;
    this.#recipe = recipe;
  }

  /**
   * The graph being explored.
   *
   * @return {Graph} The graph.
   */
  get graph() {
    return this.#graph;
  }

  /**
   * The recipe that decides the view.
   *
   * @return {Recipe} The recipe.
   */
  get recipe() {
    return this.#recipe;
  }

  /**
   * The selected entities.
   *
   * @return {Selection} The selection.
   */
  get selection() {
    return this.#selection;
  }

  /**
   * Replace the recipe and tell the subscribers, unless it is unchanged.
   *
   * @param {Recipe} recipe The new recipe.
   */
  setRecipe(recipe) {
    if (recipe.equals(this.#recipe)) return;
    this.#recipe = recipe;
    this.#notify({ recipe: true, selection: false });
  }

  /**
   * Replace the selection and tell the subscribers, unless it is unchanged.
   *
   * @param {Selection} selection The new selection.
   */
  setSelection(selection) {
    if (selection.equals(this.#selection)) return;
    this.#selection = selection;
    this.#notify({ recipe: false, selection: true });
  }

  /**
   * Ask to be told when the state changes.
   *
   * @param {function(Store, {recipe: boolean, selection: boolean}): void} listener Called with the store and what changed.
   * @return {function(): void} A function that cancels the subscription.
   */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Tell the subscribers what changed.
   *
   * @param {{recipe: boolean, selection: boolean}} change What changed.
   */
  #notify(change) {
    for (const listener of [...this.#listeners]) listener(this, change);
  }
}
