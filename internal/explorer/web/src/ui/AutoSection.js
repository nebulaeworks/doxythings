/**
 * Folds a sidebar section away while it has nothing to show, and unfolds it
 * when something arrives. It acts only when the section goes from empty to
 * not empty or back, so a section the user opened or closed by hand stays as
 * they left it until its contents change that way.
 */
export class AutoSection {
  /** The section. @type {HTMLDetailsElement} */
  #details;

  /** Says whether the section has nothing to show. @type {function(): boolean} */
  #isEmpty;

  /** Whether the section was empty when last looked at; null before the first look. @type {?boolean} */
  #wasEmpty = null;

  /**
   * Create the folding for a section.
   *
   * @param {HTMLDetailsElement} details The section.
   * @param {function(): boolean} isEmpty Says whether it has nothing to show.
   */
  constructor(details, isEmpty) {
    this.#details = details;
    this.#isEmpty = isEmpty;
  }

  /**
   * Fold the section now, and again whenever the store changes.
   *
   * @param {Store} store The application state.
   */
  start(store) {
    this.sync();
    store.subscribe(() => this.sync());
  }

  /**
   * Open or close the section if it has just become empty or not empty.
   */
  sync() {
    const empty = this.#isEmpty();
    if (empty === this.#wasEmpty) return;
    this.#wasEmpty = empty;
    this.#details.open = !empty;
  }
}
