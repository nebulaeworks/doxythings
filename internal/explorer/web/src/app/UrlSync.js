import { Recipe } from '../recipe/Recipe.js';
import { RecipeCodec } from '../recipe/RecipeCodec.js';
import { ReplaceRecipeCommand } from '../state/ReplaceRecipeCommand.js';

/**
 * Keeps the page's address in step with the recipe, so a view can be shared
 * as a link and survives a reload. The recipe lives in the URL fragment, which
 * never reaches a server.
 */
export class UrlSync {
  /** The prefix of the fragment: "r=". @type {string} */
  static KEY = 'r=';

  /** The window whose address is kept in step. @type {Window} */
  #window;

  /** The application state. @type {Store} */
  #store;

  /** Carries out commands. @type {CommandBus} */
  #bus;

  /**
   * Create the sync.
   *
   * @param {Window} window The window whose address to keep in step.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out commands.
   * @param {function(string): void} [warn] Told when the address holds a
   * recipe that cannot be read.
   */
  constructor(window, store, bus, warn = () => {}) {
    this.#warn = warn;
    this.#window = window;
    this.#store = store;
    this.#bus = bus;
  }

  /** What to tell the user when the link's recipe cannot be read. @type {string} */
  static UNREADABLE = 'That link’s view could not be read, so the current view is unchanged.';

  /** Names this visit, so entries from an earlier one are recognised. @type {string} */
  #visit = Math.random().toString(36).slice(2);

  /** Whether the recipe is being changed to follow the browser, not the user. @type {boolean} */
  #applying = false;

  /** The undo depth when the browser's history was last brought up to date. @type {number} */
  #depth = 0;

  /** How many popstate events come from history moves this class made itself. @type {number} */
  #skipPops = 0;

  /** Told when the address holds a recipe that cannot be read. @type {function(string): void} */
  #warn;

  /**
   * Whether the address carries a recipe, readable or not.
   *
   * @param {Window} window The window to read.
   * @return {boolean} True when the fragment starts with the recipe key.
   */
  static present(window) {
    return window.location.hash.replace(/^#/, '').startsWith(UrlSync.KEY);
  }

  /**
   * Read the recipe from an address.
   *
   * @param {Window} window The window to read.
   * @return {?Recipe} The recipe in the fragment, or null when there is none
   * or it cannot be read.
   */
  static read(window) {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash.startsWith(UrlSync.KEY)) return null;
    try {
      return RecipeCodec.decode(hash.slice(UrlSync.KEY.length));
    } catch {
      return null;
    }
  }

  /**
   * Start keeping the address and the browser's history in step with the
   * recipe. Each change adds a history entry, so the browser's Back and
   * Forward buttons are undo and redo; undo and redo from the page move
   * through the history the same way. A link pasted into the address bar,
   * or an entry from an earlier visit, replaces the recipe.
   */
  start() {
    this.#window.history.replaceState(this.#entry(), '');
    // A step is anything that can be undone: a recipe change, or going to an
    // entity through a link, which may change only the selection.
    this.#depth = this.#bus.depth;
    this.#store.subscribe(() => {
      if (this.#applying || this.#bus.depth === this.#depth) return;
      this.#depth = this.#bus.depth;
      this.#record();
    });
    this.#window.addEventListener('popstate', (e) => this.#popped(e.state));
    this.#window.addEventListener('hashchange', () => {
      const recipe = UrlSync.read(this.#window);
      if (recipe === null) {
        if (UrlSync.present(this.#window)) this.#warn(UrlSync.UNREADABLE);
      } else if (!recipe.equals(this.#store.recipe)) {
        this.#adopt(recipe);
      }
    });
  }

  /**
   * The history state of the current entry.
   *
   * @return {{visit: string, depth: number}} Which visit wrote it and how
   * many changes could be undone at that point.
   */
  #entry() {
    return { visit: this.#visit, depth: this.#bus.depth };
  }

  /**
   * The address that shows the current recipe.
   *
   * @return {string} The path, query and recipe fragment.
   */
  #address() {
    const empty = this.#store.recipe.equals(Recipe.empty());
    const hash = empty ? '' : `#${UrlSync.KEY}${RecipeCodec.encode(this.#store.recipe)}`;
    return hash || this.#window.location.pathname + this.#window.location.search;
  }

  /**
   * Show a recipe change in the history: a new change adds an entry, and
   * undo or redo from the page steps the browser back or forward to match.
   */
  #record() {
    const history = this.#window.history;
    const action = this.#bus.lastAction;
    if (action === 'do') {
      history.pushState(this.#entry(), '', this.#address());
    } else {
      this.#skipPops++;
      history.go(action === 'undo' ? -1 : 1);
    }
  }

  /**
   * Follow the browser's Back or Forward: undo or redo until the recipe is
   * the one the entry holds. An entry from another visit has no undo steps
   * here, so its recipe replaces the current one.
   *
   * @param {?{visit: string, depth: number}} state The entry's state.
   */
  #popped(state) {
    if (this.#skipPops > 0) {
      this.#skipPops--;
      return;
    }
    if (!state || state.visit !== this.#visit) {
      const recipe = UrlSync.read(this.#window) ?? Recipe.empty();
      if (!recipe.equals(this.#store.recipe)) this.#adopt(recipe);
      return;
    }
    this.#applying = true;
    try {
      while (this.#bus.depth > state.depth && this.#bus.canUndo) this.#bus.undo();
      while (this.#bus.depth < state.depth && this.#bus.canRedo) this.#bus.redo();
    } finally {
      this.#applying = false;
      this.#depth = this.#bus.depth;
    }
  }

  /**
   * Replace the recipe with one that came from the address, as a fresh step.
   *
   * @param {Recipe} recipe The recipe.
   */
  #adopt(recipe) {
    this.#applying = true;
    try {
      this.#bus.execute(new ReplaceRecipeCommand(recipe));
    } finally {
      this.#applying = false;
      this.#depth = this.#bus.depth;
    }
    this.#window.history.replaceState(this.#entry(), '', this.#address());
  }
}
