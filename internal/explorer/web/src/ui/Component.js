/**
 * Something on the page that draws part of the application's state. A
 * component owns one element, draws itself from the store, and sends the
 * user's actions to the command bus. Subclasses define render.
 */
export class Component {
  /** The element the component draws in. @type {HTMLElement} */
  #root;

  /** The application state. @type {Store} */
  #store;

  /** Carries out the user's actions. @type {CommandBus} */
  #bus;

  /** Cancels the store subscription. @type {?function(): void} */
  #unsubscribe = null;

  /**
   * Create a component.
   *
   * @param {HTMLElement} root The element the component draws in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   */
  constructor(root, store, bus) {
    if (new.target === Component) throw new TypeError('Component is abstract');
    this.#root = root;
    this.#store = store;
    this.#bus = bus;
  }

  /**
   * The element the component draws in.
   *
   * @return {HTMLElement} The element.
   */
  get root() {
    return this.#root;
  }

  /**
   * The application state.
   *
   * @return {Store} The store.
   */
  get store() {
    return this.#store;
  }

  /**
   * Carries out the user's actions.
   *
   * @return {CommandBus} The bus.
   */
  get bus() {
    return this.#bus;
  }

  /**
   * Draw the component and keep it up to date.
   */
  mount() {
    this.#unsubscribe = this.#store.subscribe((store, change) => this.update(change));
    this.render();
  }

  /**
   * Respond to a change in the store. By default the component draws itself
   * again; subclasses may ignore changes that do not concern them.
   *
   * @param {{recipe: boolean, selection: boolean}} change What changed.
   */
  update(change) {
    this.render();
  }

  /**
   * Draw the component from the current state.
   */
  render() {
    throw new Error(`${this.constructor.name} must define render`);
  }

  /**
   * Stop updating and release what the component holds.
   */
  dispose() {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
  }
}
