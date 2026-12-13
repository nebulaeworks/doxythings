/**
 * Converts a route made of absolute points, such as ELK's orthogonal
 * routing, into the form Cytoscape's "segments" edges take: each bend is a
 * fraction of the way from the source box's centre to the target box's
 * centre, plus a sideways distance from that line.
 */
export class EdgeRoute {
  /**
   * Express the bends of a route relative to the centre-to-centre line.
   *
   * @param {{x: number, y: number}} from The source box's centre.
   * @param {{x: number, y: number}} to The target box's centre.
   * @param {{x: number, y: number}[]} bends The bend points, in order.
   * @return {?{weights: number[], distances: number[]}} The bends in
   * Cytoscape's terms, or null when the centres coincide and no line exists.
   */
  static segments(from, to, bends) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-6) return null;
    const len = Math.sqrt(len2);
    const weights = [];
    const distances = [];
    for (const p of bends) {
      const px = p.x - from.x;
      const py = p.y - from.y;
      weights.push((px * dx + py * dy) / len2);
      distances.push((py * dx - px * dy) / len);
    }
    return { weights, distances };
  }

  /**
   * Where a point lies relative to a box's centre.
   *
   * @param {{x: number, y: number}} centre The box's centre.
   * @param {{x: number, y: number}} point The point.
   * @return {string} An endpoint in Cytoscape's "x y" pixel form.
   */
  static endpoint(centre, point) {
    return `${point.x - centre.x}px ${point.y - centre.y}px`;
  }
}
