import { Rule, PHASE } from './Rule.js';

/**
 * Overrides, for the matched entities and everything inside them, which
 * relation kinds count. A relation is affected when either end is inside a
 * matched entity. Kinds in `show` are drawn even if the recipe's settings
 * switch them off; kinds in `hide` are not drawn even if the settings switch
 * them on. Later rules override earlier ones.
 */
export class RelationsRule extends Rule {
  /** The relation kinds to draw. @type {string[]} */
  show;

  /** The relation kinds not to draw. @type {string[]} */
  hide;

  /**
   * Create a rule.
   *
   * @param {Matcher} match What selects the entities.
   * @param {string[]} [show] The kinds to draw.
   * @param {string[]} [hide] The kinds not to draw.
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
   * @return {string} "relations".
   */
  get op() {
    return 'relations';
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
   * Record the override for the matched entities and what is inside them.
   *
   * @param {DeriveContext} context The state being built.
   * @param {Entity[]} entities The entities the rule matched.
   */
  apply(context, entities) {
    context.overrideRelations(entities, this.show, this.hide);
  }

  /**
   * A short description for the recipe list.
   *
   * @return {string} For example "relations qname X, show reads, hide calls".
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
