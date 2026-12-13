import { ViewDeriver } from './ViewDeriver.js';

/**
 * How open a box is, and what a double-click makes of it. A box is closed
 * ("none"), shows only the namespaces inside it ("scopes"), or shows
 * everything directly inside it ("all"). A double-click goes round those
 * states, skipping one that would look the same as the one before: a
 * namespace with no namespaces inside, or with nothing else, simply opens
 * and closes.
 */
export class Openness {
  /**
   * How open a box is now.
   *
   * @param {ViewNode} node The box.
   * @return {string} "none", "scopes" or "all".
   */
  static of(node) {
    if (node.children.length === 0) return 'none';
    return node.closedInside ? 'scopes' : 'all';
  }

  /**
   * The states a box can be in that look different from each other.
   *
   * @param {Entity} entity The entity.
   * @param {View} view The view, which says what is hidden on purpose.
   * @param {Graph} graph The graph.
   * @return {string[]} Some of "none", "scopes" and "all", in that order;
   * just "none" when there is nothing inside to show.
   */
  static states(entity, view, graph) {
    const inside = graph.childrenOf(entity).filter((c) => view.hiddenReason(c) === null);
    if (inside.length === 0) return ['none'];
    const scopes = inside.filter((c) => ViewDeriver.isNamedScope(graph, c)).length;
    return scopes > 0 && scopes < inside.length ? ['none', 'scopes', 'all'] : ['none', 'all'];
  }

  /**
   * The state a double-click moves a box to.
   *
   * @param {ViewNode} node The box.
   * @param {View} view The view.
   * @param {Graph} graph The graph.
   * @return {?string} "none", "scopes" or "all", or null when the box has
   * nothing inside to show.
   */
  static next(node, view, graph) {
    const states = Openness.states(node.entity, view, graph);
    if (states.length === 1) return null;
    const now = Openness.of(node);
    if (now === 'all') return 'none';
    const at = states.indexOf(now);
    return states[at < 0 ? states.length - 1 : at + 1];
  }
}
