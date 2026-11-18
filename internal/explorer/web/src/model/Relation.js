/**
 * The certainty levels of a relation, from most to least reliable.
 *
 * @type {string[]}
 */
export const CERTAINTY_ORDER = ['exact', 'instantiated', 'possible', 'lexical'];

/**
 * A directed, typed link between two entities, stored at the finest level
 * (member to member) for the view to aggregate.
 */
export class Relation {
  /** The relation kind, such as "calls" or "owns". @type {string} */
  kind;

  /** The source entity's id. @type {string} */
  from;

  /** The target entity's id. @type {string} */
  to;

  /** How many distinct occurrences the relation stands for. @type {number} */
  weight;

  /** One of exact, instantiated, possible or lexical. @type {string} */
  certainty;

  /** Kind-specific fields such as mode or via. @type {Object<string, string>} */
  detail;

  /** A few of the places the relation occurs. @type {Array<{file: string, line: number}>} */
  sites;

  /**
   * Create a relation from its entry in the graph file.
   *
   * @param {object} data The relation as written in the graph file.
   */
  constructor(data) {
    this.kind = data.kind;
    this.from = data.from;
    this.to = data.to;
    this.weight = data.weight ?? 1;
    this.certainty = data.certainty ?? 'exact';
    this.detail = data.detail ?? {};
    this.sites = data.sites ?? [];
    Object.freeze(this);
  }

  /**
   * How much to trust the relation; lower is more reliable.
   *
   * @return {number} The position of its certainty in CERTAINTY_ORDER.
   */
  get doubt() {
    const i = CERTAINTY_ORDER.indexOf(this.certainty);
    return i < 0 ? CERTAINTY_ORDER.length : i;
  }
}
