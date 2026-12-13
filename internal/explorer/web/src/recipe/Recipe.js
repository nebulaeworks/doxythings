import { RecipeSettings } from './RecipeSettings.js';
import { RuleFactory } from './RuleFactory.js';

/**
 * The version of the saved recipe format.
 *
 * @type {number}
 */
export const RECIPE_VERSION = 1;

/**
 * The whole state of a view: an ordered list of rules and the settings that
 * apply to everything. The view is a pure function of the graph and the
 * recipe. Recipes are immutable; every change makes a new one, which is what
 * makes undo, redo and sharing simple.
 */
export class Recipe {
  /** The rules, in the order they were added. @type {Rule[]} */
  rules;

  /** The settings that apply to the whole view. @type {RecipeSettings} */
  settings;

  /**
   * Create a recipe.
   *
   * @param {Rule[]} [rules] The rules.
   * @param {RecipeSettings} [settings] The settings.
   */
  constructor(rules = [], settings = new RecipeSettings()) {
    this.rules = Object.freeze([...rules]);
    this.settings = settings;
    Object.freeze(this);
  }

  /**
   * A recipe with no rules and the default settings.
   *
   * @return {Recipe} The default recipe.
   */
  static empty() {
    return new Recipe();
  }

  /**
   * The recipe with a rule added at the end. A rule already present moves
   * to the end instead of appearing twice, since later rules win; when it is
   * already last, nothing changes.
   *
   * @param {Rule} rule The rule.
   * @return {Recipe} A new recipe.
   */
  withRule(rule) {
    const last = this.rules[this.rules.length - 1];
    if (last !== undefined && last.equals(rule)) return this;
    // Later rules win, so a rule given again moves to the end.
    return new Recipe([...this.rules.filter((r) => !r.equals(rule)), rule], this.settings);
  }

  /**
   * The recipe with one rule removed.
   *
   * @param {number} index The rule's position in the list.
   * @return {Recipe} A new recipe.
   */
  withoutRule(index) {
    return new Recipe(
      this.rules.filter((_, i) => i !== index),
      this.settings,
    );
  }

  /**
   * The recipe with one rule replaced by another, keeping its place.
   *
   * @param {number} index The rule's position in the list.
   * @param {Rule} rule The new rule.
   * @return {Recipe} A new recipe.
   */
  withRuleAt(index, rule) {
    return new Recipe(
      this.rules.map((r, i) => (i === index ? rule : r)),
      this.settings,
    );
  }

  /**
   * The recipe with some settings changed.
   *
   * @param {object} patch The settings to change.
   * @return {Recipe} A new recipe.
   */
  withSettings(patch) {
    return new Recipe(this.rules, this.settings.with(patch));
  }

  /**
   * Whether another recipe is the same recipe.
   *
   * @param {Recipe} other The other recipe.
   * @return {boolean} True when both save to the same JSON.
   */
  equals(other) {
    return JSON.stringify(this) === JSON.stringify(other);
  }

  /**
   * The recipe as saved.
   *
   * @return {object} A plain object with a version number.
   */
  toJSON() {
    return {
      recipe: RECIPE_VERSION,
      ...this.settings.toJSON(),
      rules: this.rules.map((r) => r.toJSON()),
    };
  }

  /**
   * Read a saved recipe.
   *
   * @param {object} data The saved recipe.
   * @return {Recipe} The recipe.
   * @throws {Error} When the version is not supported or a rule is unknown.
   */
  static fromJSON(data) {
    if (data?.recipe !== RECIPE_VERSION)
      throw new Error(`Unsupported recipe version ${data?.recipe}`);
    const { relations, minWeight, certainty, showGenerated, access } = data;
    const settings = new RecipeSettings(
      Object.fromEntries(
        Object.entries({ relations, minWeight, certainty, showGenerated, access }).filter(
          ([, v]) => v !== undefined,
        ),
      ),
    );
    return new Recipe(
      (data.rules ?? []).map((r) => RuleFactory.fromJSON(r)),
      settings,
    );
  }
}
