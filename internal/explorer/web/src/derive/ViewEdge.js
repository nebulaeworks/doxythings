/**
 * One line of the view: everything that relates one visible box to another,
 * in one direction. However many relations lie underneath, such as every call
 * between two namespaces, the pair of boxes gets one line; opening a box
 * replaces it with the lines between what is inside. The line keeps the
 * relations it stands for, so the view can explain it.
 */
export class ViewEdge {
  /** Where the edge starts. @type {ViewNode} */
  from;

  /** Where the edge ends. @type {ViewNode} */
  to;

  /** The total weight of the relations. @type {number} */
  weight = 0;

  /** The most reliable certainty among the relations. @type {string} */
  certainty = 'exact';

  /** The relations the line stands for. @type {Relation[]} */
  relations = [];

  /** The total weight of each relation kind, such as calls. @type {Map<string, number>} */
  kinds = new Map();

  /** The category of each relation kind. @type {function(string): string} */
  #categoryOf;

  /**
   * Create an edge with nothing under it yet.
   *
   * @param {ViewNode} from Where it starts.
   * @param {ViewNode} to Where it ends.
   * @param {function(string): string} categoryOf Gives the category of a
   * relation kind.
   */
  constructor(from, to, categoryOf) {
    this.from = from;
    this.to = to;
    this.#categoryOf = categoryOf;
  }

  /**
   * Add a relation to the edge.
   *
   * @param {Relation} relation The relation.
   * @param {string[]} order The certainty levels, most reliable first.
   */
  add(relation, order) {
    this.weight += relation.weight;
    if (this.relations.length === 0) this.certainty = relation.certainty;
    else if (order.indexOf(relation.certainty) < order.indexOf(this.certainty))
      this.certainty = relation.certainty;
    this.relations.push(relation);
    this.kinds.set(relation.kind, (this.kinds.get(relation.kind) ?? 0) + relation.weight);
  }

  /**
   * The kind that carries most of the weight, which decides the line's colour.
   * Ties go to the kind that sorts first, so the choice is stable.
   *
   * @return {string} The relation kind.
   */
  get kind() {
    let best = null;
    for (const [kind, weight] of [...this.kinds].sort((a, b) => a[0].localeCompare(b[0])))
      if (best === null || weight > best[1]) best = [kind, weight];
    return best[0];
  }

  /**
   * The category of the main kind.
   *
   * @return {string} The category, such as "behaviour".
   */
  get category() {
    return this.#categoryOf(this.kind);
  }

  /**
   * A key that identifies the edge in the view.
   *
   * @return {string} The two box ids.
   */
  get id() {
    return `${this.from.id}|${this.to.id}`;
  }
}
