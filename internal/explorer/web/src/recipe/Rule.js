import { Matcher } from './Matcher.js';

/**
 * The phases rules are applied in. Filters, which say which relations and
 * members count, come first so that everything after them sees their effect.
 * Exclusion comes last, so it always wins.
 *
 * @type {Object<string, number>}
 */
export const PHASE = Object.freeze({ FILTER: 0, SCOPE: 1, FOCUS: 2, EXCLUDE: 3 });

/**
 * One rule of a recipe. A rule selects entities with a Matcher and changes
 * how the view treats them. Subclasses say what the change is; the deriver
 * applies rules in phase order and never needs to know which kinds exist.
 *
 * Rules are immutable.
 */
export class Rule {
  /** What selects the entities. @type {Matcher} */
  match;

  /**
   * Create a rule.
   *
   * @param {Matcher} match What selects the entities the rule applies to.
   */
  constructor(match) {
    if (new.target === Rule) throw new TypeError('Rule is abstract');
    this.match = match;
  }

  /**
   * The rule's name in a saved recipe.
   *
   * @return {string} The operation name, such as "exclude".
   */
  get op() {
    throw new Error(`${this.constructor.name} must define op`);
  }

  /**
   * When the rule is applied relative to the others.
   *
   * @return {number} One of the PHASE values.
   */
  get phase() {
    throw new Error(`${this.constructor.name} must define phase`);
  }

  /**
   * Change the view state for the entities the rule selected.
   *
   * @param {DeriveContext} context The state being built.
   * @param {Entity[]} entities The entities the rule matched.
   */
  apply(context, entities) {
    throw new Error(`${this.constructor.name} must define apply`);
  }

  /**
   * A short description for the recipe list.
   *
   * @return {string} For example "exclude qname **::detail::**".
   */
  describe() {
    return `${this.op} ${this.match.describe()}`;
  }

  /**
   * The rule as saved in a recipe.
   *
   * @return {object} A plain object.
   */
  toJSON() {
    return { op: this.op, match: this.match.toJSON() };
  }

  /**
   * Whether another rule is the same rule.
   *
   * @param {Rule} other The other rule.
   * @return {boolean} True when both save to the same JSON.
   */
  equals(other) {
    return JSON.stringify(this) === JSON.stringify(other);
  }
}
