import { Rule, PHASE } from './Rule.js';

/**
 * Shows entities as a single box. The relations of their contents are lifted
 * onto the box.
 */
export class CollapseRule extends Rule {
  /**
   * The rule's name in a saved recipe.
   *
   * @return {string} "collapse".
   */
  get op() {
    return 'collapse';
  }

  /**
   * Collapsing is applied with the other rules about scope, in list order.
   *
   * @return {number} PHASE.SCOPE.
   */
  get phase() {
    return PHASE.SCOPE;
  }

  /**
   * Hide the contents of the matched entities.
   *
   * @param {DeriveContext} context The state being built.
   * @param {Entity[]} entities The entities the rule matched.
   */
  apply(context, entities) {
    for (const e of entities) context.showChildren(e, 'none');
  }
}
