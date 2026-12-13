/**
 * Something the user does that changes the application's state. Every change
 * is a command, so it can be undone, logged, bound to a key or triggered
 * from a menu without the caller knowing what it does.
 */
export class Command {
  /**
   * Create a command.
   */
  constructor() {
    if (new.target === Command) throw new TypeError('Command is abstract');
  }

  /**
   * Carry the command out.
   *
   * @param {Store} store The state to change.
   * @param {UndoStack} undo The undo history, for commands that change the recipe.
   */
  execute(store, undo) {
    throw new Error(`${this.constructor.name} must define execute`);
  }
}
