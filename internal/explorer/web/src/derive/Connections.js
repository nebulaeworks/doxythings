/**
 * What links the selected boxes to each other or to the rest of the picture:
 * the lines and boxes to light up, and a description of each connection for
 * the side panel. A value; ConnectionFinder works it out.
 */
export class Connections {
  /**
   * How one selected box (or a pair of them) is connected.
   *
   * "neighbours" is a single box and the lines to and from it; "direct" is a
   * pair with lines between them; "indirect" is a pair joined by the shortest
   * chains of lines, followed in the lines' direction; "shared" is a pair
   * joined only if the direction of the lines is ignored, for example because
   * both use the same thing; "none" is a pair with no connection found.
   *
   * Each path is a chain of hops; a hop holds every line between two boxes.
   *
   * @typedef {{kind: string, from: ?ViewNode, to: ?ViewNode, paths: Hop[][]}} Link
   */

  /** One entry per selected box, or per pair of selected boxes. @type {Link[]} */
  links;

  /** Whether some chains were left out to keep the picture readable. @type {boolean} */
  truncated;

  /**
   * Create connections.
   *
   * @param {Link[]} links The links found.
   * @param {boolean} [truncated] Whether some chains were left out.
   */
  constructor(links, truncated = false) {
    this.links = links;
    this.truncated = truncated;
    Object.freeze(this);
  }

  /**
   * Connections with nothing selected.
   *
   * @return {Connections} Nothing to light up.
   */
  static none() {
    return new Connections([]);
  }

  /**
   * The ids of the lines to light up.
   *
   * @return {Set<string>} Every line on any chain found.
   */
  get edgeIds() {
    return new Set(this.links.flatMap((l) => l.paths.flat().flatMap((h) => h.edges.map((e) => e.id))));
  }

  /**
   * The ids of the boxes to light up besides the selected ones: those on the
   * other end of a line, or along a chain.
   *
   * @return {Set<string>} The box ids.
   */
  get nodeIds() {
    const ids = new Set();
    for (const l of this.links)
      for (const path of l.paths)
        for (const h of path) {
          ids.add(h.from.id);
          ids.add(h.to.id);
        }
    return ids;
  }

  /**
   * Whether there is anything to light up.
   *
   * @return {boolean} True when at least one line was found.
   */
  get any() {
    return this.links.some((l) => l.paths.length > 0);
  }

  /**
   * Whether two or more boxes were selected and some pair has no connection.
   *
   * @return {boolean} True when a pair is unconnected.
   */
  get hasUnconnected() {
    return this.links.some((l) => l.kind === 'none');
  }
}
