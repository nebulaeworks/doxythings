import { FocusReach } from './FocusReach.js';

/**
 * What is drawn: the boxes, their nesting and the edges between them. A view
 * is derived from a graph and a recipe and does not change afterwards.
 */
export class View {
  /** The boxes at the top level. @type {ViewNode[]} */
  roots;

  /** Every box, by entity id. @type {Map<string, ViewNode>} */
  nodes;

  /** The edges. @type {ViewEdge[]} */
  edges;

  /** The rules that matched nothing. @type {Rule[]} */
  stale;

  /** Whether the view is narrowed to a neighbourhood. @type {boolean} */
  focused;

  /** How the focus reached each entity: which are in focus and how far the rest are. @type {FocusReach} */
  reach;

  /**
   * Create a view.
   *
   * @param {ViewNode[]} roots The top-level boxes.
   * @param {Map<string, ViewNode>} nodes Every box, by entity id.
   * @param {ViewEdge[]} edges The edges.
   * @param {Rule[]} stale The rules that matched nothing.
   * @param {boolean} focused Whether a focus rule narrowed the view.
   * @param {function(Entity): ?string} [why] Says why an entity is not drawn
   * when something other than collapsing hides it.
   * @param {function(Relation): boolean} [counts] Says whether the filters
   * let a relation be drawn: its kind and its certainty.
   * @param {FocusReach} [reach] How the focus reached each entity.
   */
  constructor(roots, nodes, edges, stale, focused, why = () => null, counts = () => true, reach = new FocusReach()) {
    this.reach = reach;
    this.#why = why;
    this.#counts = counts;
    this.roots = roots;
    this.nodes = nodes;
    this.edges = edges;
    this.stale = stale;
    this.focused = focused;
  }

  /** Says why an entity is not drawn. @type {function(Entity): ?string} */
  #why;

  /** Says whether the filters let a relation be drawn. @type {function(Relation): boolean} */
  #counts;

  /**
   * Whether the filters let a relation be drawn, by its kind (with any
   * override for its ends, or a focus that followed it) and its certainty.
   * Its ends may still be hidden; see hiddenReason.
   *
   * @param {Relation} relation The relation.
   * @return {boolean} True when the filters allow it.
   */
  counts(relation) {
    return this.#counts(relation);
  }

  /**
   * Why an entity is not drawn, when it is hidden on purpose.
   *
   * @param {Entity} entity The entity.
   * @return {?string} "excluded", "inherited" (inside an excluded entity),
   * "generated", "access", or null when it is drawn or merely collapsed.
   */
  hiddenReason(entity) {
    return this.#why(entity);
  }

  /** The edges by id, built on first use. @type {?Map<string, ViewEdge>} */
  #edgeIndex = null;

  /**
   * Find an edge.
   *
   * @param {string} id The edge's id.
   * @return {?ViewEdge} The edge, or null when the view has no such edge.
   */
  edge(id) {
    this.#edgeIndex ??= new Map(this.edges.map((e) => [e.id, e]));
    return this.#edgeIndex.get(id) ?? null;
  }

  /**
   * Find the box of an entity.
   *
   * @param {string} id The entity's id.
   * @return {?ViewNode} The box, or null when the entity is not shown.
   */
  node(id) {
    return this.nodes.get(id) ?? null;
  }
}
