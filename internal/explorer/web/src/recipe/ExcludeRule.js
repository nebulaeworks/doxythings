import { Rule, PHASE } from './Rule.js';

/**
 * Removes entities, and everything inside them, from the view. Relations
 * that touch them are dropped.
 */
export class ExcludeRule extends Rule {
  /**
   * The rule's name in a saved recipe.
   *
   * @return {string} "exclude".
   */
  get op() {
    return 'exclude';
  }

  /**
   * Exclusion is applied last, so it wins over every other rule.
   *
   * @return {number} PHASE.EXCLUDE.
   */
  get phase() {
    return PHASE.EXCLUDE;
  }

  /**
   * Exclude the matched entities and their contents.
   *
   * @param {DeriveContext} context The state being built.
   * @param {Entity[]} entities The entities the rule matched.
   */
  apply(context, entities) {
    for (const e of entities) context.exclude(e);
  }
}
