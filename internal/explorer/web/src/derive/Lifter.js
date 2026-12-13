import { CERTAINTY_ORDER } from '../model/Relation.js';
import { ViewEdge } from './ViewEdge.js';

/**
 * Turns relations into edges. A relation between two entities that are not
 * shown is lifted onto the nearest box that is: the box containing each end.
 * Everything of one kind that ends up between the same two boxes merges into
 * one edge that remembers it, so the number of lines follows the number of
 * visible boxes and kinds, not the number of relations underneath. Lines
 * between members of one class are left out: the inside view shows them.
 */
export class Lifter {
  /** The graph. @type {Graph} */
  #graph;

  /** The boxes, by entity id. @type {Map<string, ViewNode>} */
  #nodes;

  /** The state the view is built from. @type {DeriveContext} */
  #context;

  /**
   * Create a lifter.
   *
   * @param {Graph} graph The graph.
   * @param {Map<string, ViewNode>} nodes The boxes, by entity id.
   * @param {DeriveContext} context The state the view is built from.
   */
  constructor(graph, nodes, context) {
    this.#graph = graph;
    this.#nodes = nodes;
    this.#context = context;
  }

  /**
   * Find the box that stands for an entity.
   *
   * @param {Entity} entity The entity.
   * @return {?ViewNode} Its own box, else the nearest box containing it, or
   * null when it is excluded.
   */
  lift(entity) {
    for (let e = entity; e !== null; e = this.#graph.parentOf(e)) {
      if (this.#context.isExcluded(e)) return null;
      const node = this.#nodes.get(e.id);
      if (node) return node;
    }
    return null;
  }

  /**
   * Whether a relation's end counts under a focus: it is in the focus, or it
   * is drawn as a box of its own, as the members of a class opened inside the
   * focus are. Anything else inside a drawn box is outside the focus, and its
   * relations are left out rather than lifted onto the box. Without a focus,
   * every end counts.
   *
   * @param {Entity} entity The end.
   * @return {boolean} True when relations to and from it are drawn.
   */
  #counts(entity) {
    return this.#context.isKept(entity) || this.#nodes.has(entity.id);
  }

  /**
   * Whether two boxes are members of the same class, such as its methods and
   * fields, rather than types nested in it. Lines between them show how the
   * class works inside, which the inside view draws instead.
   *
   * @param {ViewNode} from One box.
   * @param {ViewNode} to The other.
   * @return {boolean} True when both sit directly in the same class's box.
   */
  static #withinClass(from, to) {
    const member = (n) => n.kindClass === 'callable' || n.kindClass === 'variable';
    return from.parent !== null && from.parent === to.parent && from.parent.kindClass === 'type' && member(from) && member(to);
  }

  /**
   * Build the edges.
   *
   * @param {RecipeSettings} settings Which relation kinds and certainty
   * levels to draw, and the weight threshold.
   * @return {ViewEdge[]} The edges.
   */
  edges(settings) {
    const certainty = new Set(settings.certainty);
    const merged = new Map();
    for (const r of this.#graph.relations) {
      if (!this.#context.relationEnabled(r) || !certainty.has(r.certainty)) continue;
      const a = this.#graph.entity(r.from);
      const b = this.#graph.entity(r.to);
      if (!this.#counts(a) || !this.#counts(b)) continue;
      const from = this.lift(a);
      const to = this.lift(b);
      if (from === null || to === null || from === to || from.contains(to) || to.contains(from))
        continue;
      if (Lifter.#withinClass(from, to)) continue;
      const key = ViewEdge.key(from.id, to.id, r.kind);
      if (!merged.has(key))
        merged.set(key, new ViewEdge(from, to, r.kind, this.#graph.relationCategory(r.kind)));
      merged.get(key).add(r, CERTAINTY_ORDER);
    }
    return [...merged.values()].filter((e) => e.weight >= settings.minWeight);
  }
}
