import { Command } from './Command.js';

/**
 * Steps back or forward through the recipes the user has been through.
 */
export class HistoryCommand extends Command {
  /** True to undo, false to redo. @type {boolean} */
  #backwards;

  /**
   * Create the command.
   *
   * @param {boolean} backwards True to undo, false to redo.
   */
  constructor(backwards) {
    super();
    this.#backwards = backwards;
  }

  /**
   * Undo or redo the last change, when there is one.
   *
   * @param {Store} store The state to change.
   * @param {UndoStack} undo The undo history.
   */
  execute(store, undo) {
    const now = { recipe: store.recipe, selection: store.selection };
    const step = this.#backwards ? undo.undo(now) : undo.redo(now);
    if (step === null) return;
    store.setRecipe(step.recipe);
    store.setSelection(step.selection);
  }
}
