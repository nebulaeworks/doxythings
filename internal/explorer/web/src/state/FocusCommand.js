import { PHASE } from '../recipe/Rule.js';
import { Recipe } from '../recipe/Recipe.js';
import { RecipeCommand } from './RecipeCommand.js';

/**
 * Changes the focus: adds focused entities, takes them away, or changes how
 * deep, which way or along which relations a focus looks. Each focused
 * entity is one focus rule, and a change keeps the rules where they are in
 * the recipe, so the boxes opened or closed after the focus stay as they
 * were. Nothing else is simplified away: the focus bar shows every focus
 * rule, and a focus the user added should not vanish because another one
 * already covers it.
 */
export class FocusCommand extends RecipeCommand {
  /** Works out the new recipe from the old. @type {function(Recipe, Graph): Recipe} */
  #change;

  /**
   * Create the command; use the static methods.
   *
   * @param {function(Recipe, Graph): Recipe} change Works out the new recipe.
   */
  constructor(change) {
    super();
    this.#change = change;
  }

  /**
   * Add focus rules after the rest.
   *
   * @param {FocusRule[]} rules The rules.
   * @return {FocusCommand} The command.
   */
  static add(rules) {
    return new FocusCommand((recipe) => rules.reduce((r, rule) => r.withRule(rule), recipe));
  }

  /**
   * Focus on some entities only: drop every other focus and add theirs.
   *
   * @param {FocusRule[]} rules The new focus rules.
   * @return {FocusCommand} The command.
   */
  static only(rules) {
    return new FocusCommand((recipe) =>
      rules.reduce((r, rule) => r.withRule(rule), FocusCommand.#without(recipe, () => true)),
    );
  }

  /**
   * Take some entities out of the focus: drop the focus rules that select
   * any of them.
   *
   * @param {Entity[]} entities The entities.
   * @return {FocusCommand} The command.
   */
  static remove(entities) {
    return new FocusCommand((recipe, graph) =>
      FocusCommand.#without(recipe, (rule) => entities.some((e) => rule.match.matches(e, graph))),
    );
  }

  /**
   * Drop one focus rule.
   *
   * @param {number} index The rule's position in the recipe.
   * @return {FocusCommand} The command.
   */
  static removeAt(index) {
    return new FocusCommand((recipe) => recipe.withoutRule(index));
  }

  /**
   * End the focus: drop every focus rule.
   *
   * @return {FocusCommand} The command.
   */
  static clear() {
    return new FocusCommand((recipe) => FocusCommand.#without(recipe, () => true));
  }

  /**
   * Change focus rules in place.
   *
   * @param {function(FocusRule, number): boolean} which Says which rules,
   * given each rule and its position in the recipe.
   * @param {function(FocusRule): object} patch The choices to change for a
   * rule, as FocusRule.with takes them.
   * @return {FocusCommand} The command.
   */
  static change(which, patch) {
    return new FocusCommand(
      (recipe) =>
        new Recipe(
          recipe.rules.map((r, i) => (r.phase === PHASE.FOCUS && which(r, i) ? r.with(patch(r)) : r)),
          recipe.settings,
        ),
    );
  }

  /**
   * The focus rules of a recipe, with their positions.
   *
   * @param {Recipe} recipe The recipe.
   * @return {Array<{rule: FocusRule, index: number}>} The rules, in order.
   */
  static rules(recipe) {
    return recipe.rules.map((rule, index) => ({ rule, index })).filter(({ rule }) => rule.phase === PHASE.FOCUS);
  }

  /**
   * A recipe without some of its focus rules.
   *
   * @param {Recipe} recipe The recipe.
   * @param {function(FocusRule): boolean} drop Says which focus rules go.
   * @return {Recipe} The new recipe.
   */
  static #without(recipe, drop) {
    return new Recipe(
      recipe.rules.filter((r) => r.phase !== PHASE.FOCUS || !drop(r)),
      recipe.settings,
    );
  }

  /**
   * Work out the new recipe.
   *
   * @param {Recipe} recipe The current recipe.
   * @param {Graph} graph The graph being explored.
   * @return {Recipe} The recipe after the change.
   */
  change(recipe, graph) {
    return this.#change(recipe, graph);
  }

  /**
   * The recipe is kept as asked for.
   *
   * @return {boolean} False.
   */
  get simplifies() {
    return false;
  }
}
