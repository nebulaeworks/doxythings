/**
 * The recipes the user has moved through, so a change can be undone and
 * redone.
 */
export class UndoStack {
  /** The recipes before the current one, oldest first. @type {Recipe[]} */
  #past = [];

  /** The recipes undone, most recently undone last. @type {Recipe[]} */
  #future = [];

  /**
   * Remember a recipe that is about to be replaced. Anything that could have
   * been redone is forgotten.
   *
   * @param {Recipe} recipe The recipe being replaced.
   */
  record(recipe) {
    this.#past.push(recipe);
    this.#future = [];
  }

  /**
   * Step back.
   *
   * @param {Recipe} current The current recipe, kept so it can be redone.
   * @return {?Recipe} The previous recipe, or null when there is none.
   */
  undo(current) {
    if (this.#past.length === 0) return null;
    this.#future.push(current);
    return this.#past.pop();
  }

  /**
   * Step forward again.
   *
   * @param {Recipe} current The current recipe, kept so it can be undone.
   * @return {?Recipe} The recipe that was undone, or null when there is none.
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
   * @return {boolean} True when a previous recipe is remembered.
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
