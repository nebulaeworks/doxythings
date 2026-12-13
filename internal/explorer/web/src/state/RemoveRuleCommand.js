import { RecipeCommand } from './RecipeCommand.js';

/**
 * Removes one rule from the recipe.
 */
export class RemoveRuleCommand extends RecipeCommand {
  /** The rule's position in the recipe. @type {number} */
  #index;

  /**
   * Create the command.
   *
   * @param {number} index The position of the rule to remove.
   */
  constructor(index) {
    super();
    this.#index = index;
  }

  /**
   * Remove the rule.
   *
   * @param {Recipe} recipe The current recipe.
   * @return {Recipe} The recipe without the rule.
   */
  change(recipe) {
    return recipe.withoutRule(this.#index);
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
