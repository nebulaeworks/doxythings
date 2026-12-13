import { Matcher } from './Matcher.js';
import { ExcludeRule } from './ExcludeRule.js';
import { CollapseRule } from './CollapseRule.js';
import { ExpandRule } from './ExpandRule.js';
import { OutlineRule } from './OutlineRule.js';
import { FocusRule } from './FocusRule.js';
import { RelationsRule } from './RelationsRule.js';
import { AccessRule } from './AccessRule.js';

/**
 * Builds rules from their saved form. This is the one place that knows every
 * rule kind, so adding a kind means adding a class and one entry here.
 */
export class RuleFactory {
  /**
   * Build a rule from its saved form.
   *
   * @param {object} data The rule as saved: an op, a match and any extras.
   * @return {Rule} The rule.
   * @throws {Error} When the operation is not known.
   */
  static fromJSON(data) {
    const match = new Matcher(data.match ?? {});
    switch (data.op) {
      case 'exclude':
        return new ExcludeRule(match);
      case 'collapse':
        return new CollapseRule(match);
      case 'outline':
        return new OutlineRule(match);
      case 'expand':
        return new ExpandRule(match, data.depth ?? 1);
      case 'focus':
        return new FocusRule(
          match,
          data.relations ?? null,
          data.direction ?? 'both',
          data.hops ?? 1,
        );
      case 'relations':
        return new RelationsRule(match, data.show ?? [], data.hide ?? []);
      case 'access':
        return new AccessRule(match, data.show ?? [], data.hide ?? []);
      default:
        throw new Error(`Unknown recipe rule "${data.op}"`);
    }
  }
}
