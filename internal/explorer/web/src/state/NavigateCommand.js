import { Command } from './Command.js';
import { RevealCommand } from './RevealCommand.js';
import { Selection } from './Selection.js';
import { RecipeSimplifier } from '../derive/RecipeSimplifier.js';

/**
 * Goes to an entity, as following a link does: makes it visible and selects
 * it, as one step the browser's Back button, or Undo, takes back to the view
 * and selection before. Plain clicks on boxes select without a step, so Back
 * does not have to walk through every click.
 */
export class NavigateCommand extends Command {
  /** Drops rules the reveal makes redundant. @type {RecipeSimplifier} */
  static #simplifier = new RecipeSimplifier();

  /** The entity to go to. @type {string} */
  #id;

  /** The view as it is now. @type {View} */
  #view;

  /**
   * Create the command.
   *
   * @param {string} id The entity's id.
   * @param {View} view The view as it is now.
   */
  constructor(id, view) {
    super();
    this.#id = id;
    this.#view = view;
  }

  /**
   * Reveal and select the entity, remembering where the user was.
   *
   * @param {Store} store The state to change.
   * @param {UndoStack} undo The undo history.
   */
  execute(store, undo) {
    const before = { recipe: store.recipe, selection: store.selection };
    const revealed = new RevealCommand(this.#id, this.#view).change(store.recipe, store.graph);
    const recipe = revealed === store.recipe ? revealed : NavigateCommand.#simplifier.simplify(revealed, store.graph);
    const selection = Selection.only(this.#id);
    if (recipe.equals(before.recipe) && selection.equals(before.selection)) return;
    undo.record(before);
    store.setRecipe(recipe);
    store.setSelection(selection);
  }
}
