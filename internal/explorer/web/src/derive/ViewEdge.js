/**
 * One line of the view: every relation of one kind that runs from one
 * visible box to another. However many relations of that kind lie
 * underneath, such as every call between two namespaces, the pair of boxes
 * gets one line for it; opening a box replaces it with the lines between what
 * is inside. Each kind gets its own line, so each can be drawn in its own
 * style. The line keeps the relations it stands for, so the view can explain
 * it.
 */
export class ViewEdge {
  /** Where the edge starts. @type {ViewNode} */
  from;

  /** Where the edge ends. @type {ViewNode} */
  to;

  /** The relation kind, such as "calls". @type {string} */
  kind;

  /** The kind's category, such as "behaviour". @type {string} */
  category;

  /** The total weight of the relations. @type {number} */
  weight = 0;

  /** The most reliable certainty among the relations. @type {string} */
  certainty = 'exact';

  /** The relations the line stands for. @type {Relation[]} */
  relations = [];

  /**
   * Create an edge with nothing under it yet.
   *
   * @param {ViewNode} from Where it starts.
   * @param {ViewNode} to Where it ends.
   * @param {string} kind The relation kind it carries.
   * @param {string} category The kind's category.
   */
  constructor(from, to, kind, category) {
    this.from = from;
    this.to = to;
    this.kind = kind;
    this.category = category;
  }

  /**
   * Add a relation of the edge's kind.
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
  }

  /**
   * The key that identifies an edge in a view.
   *
   * @param {string} from The id of the box it starts at.
   * @param {string} to The id of the box it ends at.
   * @param {string} kind The relation kind.
   * @return {string} The key.
   */
  static key(from, to, kind) {
    return `${from}|${to}|${kind}`;
  }

  /**
   * A key that identifies the edge in the view.
   *
   * @return {string} The two box ids and the kind.
   */
  get id() {
    return ViewEdge.key(this.from.id, this.to.id, this.kind);
  }
}
