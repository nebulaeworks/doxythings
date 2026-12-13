import { LayoutEngine } from './LayoutEngine.js';

/**
 * A layout engine that hands each view to whichever of several engines the
 * user has chosen, and remembers the choice. The rest of the application sees
 * one engine.
 */
export class LayoutSwitcher extends LayoutEngine {
  /** The key the choice is stored under by default. @type {string} */
  static KEY = 'doxythings.layout';

  /** The engines the user can choose from. @type {Array<{id: string, label: string, engine: LayoutEngine}>} */
  #choices;

  /** Where the choice is remembered, or null. @type {?{getItem: Function, setItem: Function}} */
  #storage;

  /** The id of the chosen engine. @type {string} */
  #current;

  /** The key the choice is stored under. @type {string} */
  #key;

  /**
   * Create a switcher.
   *
   * @param {Array<{id: string, label: string, engine: LayoutEngine}>} choices
   * The engines the user can choose from; the first is the default.
   * @param {?{getItem: Function, setItem: Function}} [storage] Where to
   * remember the choice, such as the browser's localStorage; reads and
   * writes that fail are ignored.
   * @param {string} [key] The key to store the choice under, so that two
   * switchers, such as the main view's and the inside view's, remember
   * their choices apart.
   */
  constructor(choices, storage = null, key = LayoutSwitcher.KEY) {
    super();
    this.#choices = choices;
    this.#storage = storage;
    this.#key = key;
    this.#current = choices[0].id;
    try {
      const saved = storage?.getItem(key);
      if (choices.some((c) => c.id === saved)) this.#current = saved;
    } catch {
      // storage can be blocked; the default stands
    }
  }

  /**
   * The engines the user can choose from.
   *
   * @return {Array<{id: string, label: string}>} Their ids and names.
   */
  get choices() {
    return this.#choices.map(({ id, label }) => ({ id, label }));
  }

  /**
   * The id of the chosen engine.
   *
   * @return {string} The id.
   */
  get current() {
    return this.#current;
  }

  /**
   * Choose an engine and remember the choice.
   *
   * @param {string} id The engine's id; an unknown id is ignored.
   */
  choose(id) {
    if (!this.#choices.some((c) => c.id === id)) return;
    this.#current = id;
    try {
      this.#storage?.setItem(this.#key, id);
    } catch {
      // the choice still applies for this visit
    }
  }

  /**
   * Lay a view out with the chosen engine.
   *
   * @param {View} view The view.
   * @return {Promise<Layout>} Where every box goes.
   */
  async layout(view) {
    return this.#choices.find((c) => c.id === this.#current).engine.layout(view);
  }
}
