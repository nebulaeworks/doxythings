import { UndoStack } from './UndoStack.js';
import { HistoryCommand } from './HistoryCommand.js';

/**
 * Carries commands out. Components send commands here instead of changing the
 * store themselves, so everything the user does goes through one place.
 */
export class CommandBus {
  /** The state commands change. @type {Store} */
  #store;

  /** The undo history. @type {UndoStack} */
  #undo;

  /** What the last command did to the history: "do", "undo" or "redo". @type {string} */
  #lastAction = 'do';

  /**
   * Create a bus.
   *
   * @param {Store} store The state commands change.
   * @param {UndoStack} [undo] The undo history.
   */
  constructor(store, undo = new UndoStack()) {
    this.#store = store;
    this.#undo = undo;
  }

  /**
   * Carry a command out.
   *
   * @param {Command} command The command.
   */
  execute(command) {
    this.#lastAction = 'do';
    command.execute(this.#store, this.#undo);
  }

  /**
   * Undo the last change to the recipe.
   */
  undo() {
    this.#step(true);
  }

  /**
   * Redo the last undone change.
   */
  redo() {
    this.#step(false);
  }

  /**
   * Step back or forward through the history. The kind of step is recorded
   * before the store tells anyone, so subscribers can tell it from a new change.
   *
   * @param {boolean} backwards True to undo, false to redo.
   */
  #step(backwards) {
    this.#lastAction = backwards ? 'undo' : 'redo';
    new HistoryCommand(backwards).execute(this.#store, this.#undo);
  }

  /**
   * What the last command did to the undo history. A new change is "do";
   * stepping back is "undo" and stepping forward "redo".
   *
   * @return {string} "do", "undo" or "redo".
   */
  get lastAction() {
    return this.#lastAction;
  }

  /**
   * How many changes can be undone: the position in the history.
   *
   * @return {number} The undo depth.
   */
  get depth() {
    return this.#undo.depth;
  }

  /**
   * Whether there is anything to undo.
   *
   * @return {boolean} True when an undo would do something.
   */
  get canUndo() {
    return this.#undo.canUndo;
  }

  /**
   * Whether there is anything to redo.
   *
   * @return {boolean} True when a redo would do something.
   */
  get canRedo() {
    return this.#undo.canRedo;
  }
}
