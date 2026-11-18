import { Rule, PHASE } from './Rule.js';

/**
 * Shows the contents of entities, to a given depth.
 */
export class ExpandRule extends Rule {
  /** How many levels of contents to show. @type {number} */
  depth;

  /**
   * Create an expand rule.
   *
   * @param {Matcher} match What selects the entities to expand.
   * @param {number} depth How many levels to show; 1 shows direct contents.
   */
  constructor(match, depth = 1) {
    super(match);
    this.depth = depth;
    Object.freeze(this);
  }

  /**
   * The rule's name in a saved recipe.
   *
   * @return {string} "expand".
   */
  get op() {
    return 'expand';
  }

  /**
   * Expanding is applied with the other rules about scope, in list order.
   *
   * @return {number} PHASE.SCOPE.
   */
  get phase() {
    return PHASE.SCOPE;
  }

  /**
   * Show the contents of the matched entities, and of their contents down to
   * the rule's depth.
   *
   * @param {DeriveContext} context The state being built.
   * @param {Entity[]} entities The entities the rule matched.
   */
  apply(context, entities) {
    const open = (entity, levels) => {
      if (levels <= 0) return;
      context.showChildren(entity, 'all');
      for (const c of context.graph.childrenOf(entity)) open(c, levels - 1);
    };
    for (const e of entities) open(e, this.depth);
  }

  /**
   * A short description for the recipe list.
   *
   * @return {string} For example "expand qname kora::ir, depth 2".
   */
  describe() {
    return `${super.describe()}, depth ${this.depth}`;
  }

  /**
   * The rule as saved in a recipe.
   *
   * @return {object} A plain object.
   */
  toJSON() {
    return { ...super.toJSON(), depth: this.depth };
  }
}
