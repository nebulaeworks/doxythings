import { Command } from './Command.js';
import { RecipeSimplifier } from '../derive/RecipeSimplifier.js';

/**
 * A command that changes the recipe. It computes the new recipe from the old
 * one, and when something changed it records the old recipe so the change can
 * be undone.
 */
export class RecipeCommand extends Command {
  /** Drops rules a change makes redundant. @type {RecipeSimplifier} */
  static #simplifier = new RecipeSimplifier();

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
   * Whether rules that change nothing are dropped afterwards. A command that
   * puts in exactly the recipe the user asked for, such as removing one rule,
   * says no, and so does a change of settings, after which a rule that
   * changes nothing now may matter again once the setting is changed back.
   *
   * @return {boolean} True to simplify.
   */
  get simplifies() {
    return true;
  }

  /**
   * Replace the recipe, remembering the old one for undo.
   *
   * @param {Store} store The state to change.
   * @param {UndoStack} undo The undo history.
   */
  execute(store, undo) {
    const before = store.recipe;
    let after = this.change(before, store.graph);
    if (this.simplifies) after = RecipeCommand.#simplifier.simplify(after, store.graph);
    if (after.equals(before)) return;
    undo.record({ recipe: before, selection: store.selection });
    store.setRecipe(after);
  }
}
