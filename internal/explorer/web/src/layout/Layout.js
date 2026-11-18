/**
 * Where every box of a view goes. Positions are absolute: a box inside
 * another has coordinates in the same space as the one containing it.
 */
export class Layout {
  /** The position and size of each box, by entity id. @type {Map<string, {x: number, y: number, width: number, height: number}>} */
  boxes;

  /** The route of each edge as absolute points, start to end, by edge id. @type {Map<string, {x: number, y: number}[]>} */
  routes;

  /** How the renderer should draw edges that have no route: "orthogonal" or "curved". @type {string} */
  edgeStyle;

  /** How long the layout took, in milliseconds. @type {number} */
  ms;

  /**
   * Create a layout.
   *
   * @param {Map<string, {x: number, y: number, width: number, height: number}>} boxes
   * The position and size of each box, by entity id.
   * @param {number} ms How long the layout took.
   * @param {Map<string, {x: number, y: number}[]>} [routes] The route of each
   * edge, by edge id; edges without one are drawn by the renderer.
   * @param {string} [edgeStyle] "orthogonal" for right-angled lines, which
   * suit layered layouts, or "curved" for the others.
   */
  constructor(boxes, ms, routes = new Map(), edgeStyle = 'orthogonal') {
    this.edgeStyle = edgeStyle;
    this.routes = routes;
    this.boxes = boxes;
    this.ms = ms;
  }
}
