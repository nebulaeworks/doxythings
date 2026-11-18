import { RecipeCommand } from './RecipeCommand.js';

/**
 * Adds a rule to the end of the recipe.
 */
export class AddRuleCommand extends RecipeCommand {
  /** The rule to add. @type {Rule} */
  #rule;

  /**
   * Create the command.
   *
   * @param {Rule} rule The rule to add.
   */
  constructor(rule) {
    super();
    this.#rule = rule;
  }

  /**
   * Add the rule.
   *
   * @param {Recipe} recipe The current recipe.
   * @return {Recipe} The recipe with the rule added.
   */
  change(recipe) {
    return recipe.withRule(this.#rule);
  }
}
