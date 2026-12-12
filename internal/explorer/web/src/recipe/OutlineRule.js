import { Rule, PHASE } from './Rule.js';

/**
 * Shows only the namespaces, and other named scopes, inside entities: the
 * middle state of a namespace, between closed and fully open. It is what a
 * scope shows when no rule says otherwise, so the rule matters only after an
 * earlier expand or collapse of the same entity.
 */
export class OutlineRule extends Rule {
  /**
   * The rule's name in a saved recipe.
   *
   * @return {string} "outline".
   */
  get op() {
    return 'outline';
  }

  /**
   * Outlining is applied with the other rules about scope, in list order.
   *
   * @return {number} PHASE.SCOPE.
   */
  get phase() {
    return PHASE.SCOPE;
  }

  /**
   * Show only the named scopes inside the matched entities.
   *
   * @param {DeriveContext} context The state the view is built from.
   * @param {Entity[]} entities The matched entities.
   */
  apply(context, entities) {
    for (const e of entities) context.showChildren(e, 'scopes');
  }
}
