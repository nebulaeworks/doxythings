import { Command } from './Command.js';

/**
 * A command that changes the recipe. It computes the new recipe from the old
 * one, and when something changed it records the old recipe so the change can
 * be undone.
 */
export class RecipeCommand extends Command {
  /**
   * Create a recipe command.
   */
  constructor() {
    super();
    if (new.target === RecipeCommand) throw new TypeError('RecipeCommand is abstract');
  }

  /**
   * Work out the new recipe.
   *
   * @param {Recipe} recipe The current recipe.
   * @param {Graph} graph The graph being explored.
   * @return {Recipe} The recipe after the change; the same one when nothing changes.
   */
  change(recipe, graph) {
    throw new Error(`${this.constructor.name} must define change`);
  }

  /**
   * Replace the recipe, remembering the old one for undo.
   *
   * @param {Store} store The state to change.
   * @param {UndoStack} undo The undo history.
   */
  execute(store, undo) {
    const before = store.recipe;
    const after = this.change(before, store.graph);
    if (after.equals(before)) return;
    undo.record(before);
    store.setRecipe(after);
  }
}
