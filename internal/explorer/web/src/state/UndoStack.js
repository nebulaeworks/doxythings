/**
 * The states the user has moved through, so a change can be undone and
 * redone: each is a recipe and the selection that went with it.
 */
export class UndoStack {
  /**
   * One state: a recipe and a selection.
   *
   * @typedef {{recipe: Recipe, selection: Selection}} Snapshot
   */

  /** The states before the current one, oldest first. @type {Snapshot[]} */
  #past = [];

  /** The states undone, most recently undone last. @type {Snapshot[]} */
  #future = [];

  /**
   * Remember a state that is about to be replaced. Anything that could have
   * been redone is forgotten.
   *
   * @param {Snapshot} state The state being replaced.
   */
  record(state) {
    this.#past.push(state);
    this.#future = [];
  }

  /**
   * Step back.
   *
   * @param {Snapshot} current The current state, kept so it can be redone.
   * @return {?Snapshot} The previous state, or null when there is none.
   */
  undo(current) {
    if (this.#past.length === 0) return null;
    this.#future.push(current);
    return this.#past.pop();
  }

  /**
   * Step forward again.
   *
   * @param {Snapshot} current The current state, kept so it can be undone.
   * @return {?Snapshot} The state that was undone, or null when there is none.
   */
  redo(current) {
    if (this.#future.length === 0) return null;
    this.#past.push(current);
    return this.#future.pop();
  }

  /**
   * How many changes can be undone.
   *
   * @return {number} The number of recorded changes.
   */
  get depth() {
    return this.#past.length;
  }

  /**
   * Whether there is anything to undo.
   *
   * @return {boolean} True when a previous state is remembered.
   */
  get canUndo() {
    return this.#past.length > 0;
  }

  /**
   * Whether there is anything to redo.
   *
   * @return {boolean} True when an undone recipe is remembered.
   */
  get canRedo() {
    return this.#future.length > 0;
  }
}
