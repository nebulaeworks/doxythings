import { FocusRule } from '../recipe/FocusRule.js';

/**
 * The choices a new focus starts with: how deep it looks, which way and
 * along which relations. They follow what the user chose last, in the focus
 * bar or the right-click menu.
 */
export class FocusDefaults {
  /** The deepest a focus looks before it means all the way. @type {number} */
  static MAX = 9;

  /** How many relations a new focus follows. @type {number} */
  hops = 1;

  /** Which way a new focus follows them: "in", "out" or "both". @type {string} */
  direction = 'both';

  /** The relation kinds a new focus follows, or null for the enabled kinds. @type {?string[]} */
  relations = null;

  /**
   * A focus on an entity with these choices.
   *
   * @param {Matcher} match What selects the entity.
   * @return {FocusRule} The rule.
   */
  rule(match) {
    return new FocusRule(match, this.relations, this.direction, this.hops);
  }

  /**
   * The depth one step deeper or shallower: 1 to MAX, then all the way.
   *
   * @param {number} hops The depth now.
   * @param {number} by +1 for deeper, -1 for shallower.
   * @return {number} The new depth.
   */
  static step(hops, by) {
    if (hops >= FocusRule.ALL) return by < 0 ? FocusDefaults.MAX : FocusRule.ALL;
    const next = hops + by;
    if (next > FocusDefaults.MAX) return FocusRule.ALL;
    return Math.max(1, next);
  }

  /**
   * A depth as shown: its number, or ∞ for all the way.
   *
   * @param {number} hops The depth.
   * @return {string} The text.
   */
  static label(hops) {
    return hops >= FocusRule.ALL ? '∞' : String(hops);
  }
}
