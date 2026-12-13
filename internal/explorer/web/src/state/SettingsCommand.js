import { RecipeCommand } from './RecipeCommand.js';

/**
 * Changes the recipe's settings: the relation kinds, certainty levels or the
 * weight threshold.
 */
export class SettingsCommand extends RecipeCommand {
  /** The settings to change. @type {object} */
  #patch;

  /**
   * Create the command.
   *
   * @param {object} patch The settings to change: any of relations,
   * certainty and minWeight.
   */
  constructor(patch) {
    super();
    this.#patch = patch;
  }

  /**
   * Change the settings.
   *
   * @param {Recipe} recipe The current recipe.
   * @return {Recipe} The recipe with the new settings.
   */
  change(recipe) {
    return recipe.withSettings(this.#patch);
  }

  /**
   * Rules are kept: a rule that changes nothing under the new settings may
   * matter again once they are changed back.
   *
   * @return {boolean} False.
   */
  get simplifies() {
    return false;
  }
}
