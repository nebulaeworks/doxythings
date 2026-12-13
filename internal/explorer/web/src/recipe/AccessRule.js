import { Rule, PHASE } from './Rule.js';

/**
 * Overrides, for the members of the matched entities (everything inside
 * them), which access levels are shown. Levels in `show` are shown even if
 * the recipe's settings hide them; levels in `hide` are hidden even if the
 * settings show them. Later rules override earlier ones.
 */
export class AccessRule extends Rule {
  /** The access levels to show. @type {string[]} */
  show;

  /** The access levels to hide. @type {string[]} */
  hide;

  /**
   * Create a rule.
   *
   * @param {Matcher} match What selects the entities whose members it governs.
   * @param {string[]} [show] The levels to show.
   * @param {string[]} [hide] The levels to hide.
   */
  constructor(match, show = [], hide = []) {
    super(match);
    this.show = Object.freeze([...show].sort());
    this.hide = Object.freeze([...hide].sort());
    Object.freeze(this);
  }

  /**
   * The rule's name in a saved recipe.
   *
   * @return {string} "access".
   */
  get op() {
    return 'access';
  }

  /**
   * Filters come before everything else.
   *
   * @return {number} PHASE.FILTER.
   */
  get phase() {
    return PHASE.FILTER;
  }

  /**
   * Record the override for the members of the matched entities.
   *
   * @param {DeriveContext} context The state being built.
   * @param {Entity[]} entities The entities the rule matched.
   */
  apply(context, entities) {
    context.overrideAccess(entities, this.show, this.hide);
  }

  /**
   * A short description for the recipe list.
   *
   * @return {string} For example "access qname X, hide private".
   */
  describe() {
    const parts = [super.describe()];
    if (this.show.length) parts.push(`show ${this.show.join('+')}`);
    if (this.hide.length) parts.push(`hide ${this.hide.join('+')}`);
    return parts.join(', ');
  }

  /**
   * The rule as saved in a recipe.
   *
   * @return {object} A plain object.
   */
  toJSON() {
    return { ...super.toJSON(), show: [...this.show], hide: [...this.hide] };
  }
}
