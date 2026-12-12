import { RecipeCommand } from './RecipeCommand.js';

/**
 * Replaces the whole recipe, for resetting it or loading a saved one.
 */
export class ReplaceRecipeCommand extends RecipeCommand {
  /** The recipe to switch to. @type {Recipe} */
  #recipe;

  /**
   * Create the command.
   *
   * @param {Recipe} recipe The recipe to switch to.
   */
  constructor(recipe) {
    super();
    this.#recipe = recipe;
  }

  /**
   * Switch to the other recipe.
   *
   * @return {Recipe} The recipe given to the constructor.
   */
  change() {
    return this.#recipe;
  }

  /**
   * The recipe is kept exactly as asked for.
   *
   * @return {boolean} False.
   */
  get simplifies() {
    return false;
  }
}
