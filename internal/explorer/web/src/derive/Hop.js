/**
 * One step of a chain between boxes: every line that runs from one box to
 * another. Lines of several kinds can join the same two boxes; a chain passes
 * through all of them at once, so they light up together.
 */
export class Hop {
  /** Where the step starts. @type {ViewNode} */
  from;

  /** Where the step ends. @type {ViewNode} */
  to;

  /** The lines from one box to the other, one per relation kind. @type {ViewEdge[]} */
  edges;

  /**
   * Create a hop.
   *
   * @param {ViewNode} from Where it starts.
   * @param {ViewNode} to Where it ends.
   * @param {ViewEdge[]} edges The lines between them, in that direction.
   */
  constructor(from, to, edges) {
    this.from = from;
    this.to = to;
    this.edges = edges;
    Object.freeze(this);
  }

  /**
   * Group a view's lines into hops, one per ordered pair of boxes.
   *
   * @param {ViewEdge[]} edges The lines.
   * @return {Hop[]} The hops, in the order their first line appears.
   */
  static group(edges) {
    const byPair = new Map();
    for (const e of edges) {
      const key = `${e.from.id}\u0000${e.to.id}`;
      if (!byPair.has(key)) byPair.set(key, []);
      byPair.get(key).push(e);
    }
    return [...byPair.values()].map((list) => new Hop(list[0].from, list[0].to, list));
  }

  /**
   * The relation kinds the hop carries.
   *
   * @return {string[]} The kinds, in the order of the lines.
   */
  get kinds() {
    return this.edges.map((e) => e.kind);
  }
}
