import { Rule, PHASE } from './Rule.js';

/**
 * Keeps only the neighbourhood of the matched entities (and, for a container,
 * everything inside it): everything reachable
 * from them along the chosen relations, in the chosen direction, within a
 * number of hops. Several focus rules combine as a union.
 *
 * Named relation kinds, or "*" for every kind, are also drawn in the view,
 * whatever the filter says: a focus that followed a kind should show the
 * lines it followed.
 */
export class FocusRule extends Rule {
  /** As many hops as it takes: everything reachable. @type {number} */
  static ALL = 99;

  /** The relation kinds to follow that stand for every kind. @type {string[]} */
  static EVERY = Object.freeze(['*']);

  /** The relation kinds to follow; null means the recipe's enabled kinds. @type {?string[]} */
  relations;

  /** Which way to follow them: "in", "out" or "both". @type {string} */
  direction;

  /** How many relations to follow from the matched entities. @type {number} */
  hops;

  /**
   * Create a focus rule.
   *
   * @param {Matcher} match What selects the entities to start from.
   * @param {?string[]} [relations] The relation kinds to follow, or null for
   * the recipe's enabled kinds.
   * @param {string} [direction] "in", "out" or "both".
   * @param {number} [hops] How far to follow.
   */
  constructor(match, relations = null, direction = 'both', hops = 1) {
    super(match);
    this.relations = relations === null ? null : Object.freeze([...relations]);
    this.direction = direction;
    this.hops = hops;
    Object.freeze(this);
  }

  /**
   * The rule's name in a saved recipe.
   *
   * @return {string} "focus".
   */
  get op() {
    return 'focus';
  }

  /**
   * Focus narrows the view after scope rules and before exclusion.
   *
   * @return {number} PHASE.FOCUS.
   */
  get phase() {
    return PHASE.FOCUS;
  }

  /**
   * Add the neighbourhoods of the matched entities to the focus.
   *
   * @param {DeriveContext} context The state being built.
   * @param {Entity[]} entities The entities the rule matched.
   */
  apply(context, entities) {
    const explicit = this.relations === null ? null : new Set(this.relations);
    const every = explicit !== null && explicit.has('*');
    const follows = (r) => (explicit === null ? context.relationEnabled(r) : every || explicit.has(r.kind));
    if (explicit !== null) context.draw(every ? null : this.relations);
    // Relations belong to members, so a container starts from everything in it.
    const reach = context.reach;
    const origin = new Map();
    for (const e of entities) {
      reach.focus(e, this.hops);
      for (const d of [e, ...context.graph.descendantsOf(e)]) {
        if (!origin.has(d)) origin.set(d, e);
        reach.reach(d, 0, e, null);
      }
    }
    const seen = new Set(origin.keys());
    let frontier = [...seen];
    for (let hop = 0; hop < this.hops; hop++) {
      const next = [];
      for (const e of frontier) {
        const links = [];
        if (this.direction !== 'in') links.push(...context.graph.outgoing(e).map((r) => [r, r.to]));
        if (this.direction !== 'out')
          links.push(...context.graph.incoming(e).map((r) => [r, r.from]));
        for (const [r, otherId] of links) {
          const other = context.graph.entity(otherId);
          if (follows(r) && !seen.has(other)) {
            seen.add(other);
            origin.set(other, origin.get(e));
            reach.reach(other, hop + 1, origin.get(e), r);
            next.push(other);
          }
        }
      }
      frontier = next;
    }
    context.keep(seen);
  }

  /**
   * The same focus with some of its choices changed.
   *
   * @param {{relations: ?(string[]|undefined), direction: (string|undefined), hops: (number|undefined)}} patch
   * The choices to change; the rest stay.
   * @return {FocusRule} The new rule.
   */
  with(patch) {
    const pick = (key) => (patch[key] === undefined ? this[key] : patch[key]);
    return new FocusRule(this.match, pick('relations'), pick('direction'), pick('hops'));
  }

  /**
   * A short description for the recipe list.
   *
   * @return {string} For example "focus qname X, calls out, 2 hops".
   */
  describe() {
    const kinds =
      this.relations === null ? 'enabled relations' : this.relations.includes('*') ? 'every relation' : this.relations.join('+');
    const reach = this.hops >= FocusRule.ALL ? 'all the way' : `${this.hops} hop${this.hops === 1 ? '' : 's'}`;
    return `${super.describe()}, ${kinds} ${this.direction}, ${reach}`;
  }

  /**
   * The rule as saved in a recipe.
   *
   * @return {object} A plain object.
   */
  toJSON() {
    const o = { ...super.toJSON(), direction: this.direction, hops: this.hops };
    if (this.relations !== null) o.relations = [...this.relations];
    return o;
  }
}
