import { DeriveContext } from './DeriveContext.js';
import { Lifter } from './Lifter.js';
import { View } from './View.js';
import { ViewNode } from './ViewNode.js';

/**
 * Derives a view from a graph and a recipe. The result depends on nothing
 * else, so the same inputs always give the same view.
 *
 * The order of events is fixed: start from the default view (scopes show the
 * named scopes inside them, everything else is a single box), apply the rules by
 * phase (expand and collapse in list order, then focus, then exclude, so
 * exclusion always wins), build the boxes, lift every relation onto the boxes
 * and apply the settings.
 */
export class ViewDeriver {
  /**
   * Derive a view.
   *
   * @param {Graph} graph The graph.
   * @param {Recipe} recipe The recipe.
   * @return {View} The view.
   */
  derive(graph, recipe) {
    const context = new DeriveContext(graph, recipe.settings);
    const stale = [];
    const ordered = [...recipe.rules].sort((a, b) => a.phase - b.phase);
    for (const rule of ordered) {
      const matched = rule.match.select(graph);
      if (matched.length === 0) stale.push(rule);
      rule.apply(context, matched);
    }
    const nodes = new Map();
    const roots = [];
    for (const entity of graph.roots) {
      const node = this.#build(graph, context, entity, null, nodes);
      if (node !== null) roots.push(node);
    }
    const edges = new Lifter(graph, nodes, context).edges(recipe.settings);
    return new View(roots, nodes, edges, stale, context.focused, (e) => context.hiddenReason(e));
  }

  /**
   * Build the box of an entity and the boxes inside it.
   *
   * @param {Graph} graph The graph.
   * @param {DeriveContext} context The state the view is built from.
   * @param {Entity} entity The entity.
   * @param {?ViewNode} parent The box containing it.
   * @param {Map<string, ViewNode>} nodes Where every box is recorded.
   * @return {?ViewNode} The box, or null when the entity is not shown.
   */
  #build(graph, context, entity, parent, nodes) {
    if (context.isExcluded(entity) || context.isAccessHidden(entity) || !context.shownInFocus(entity))
      return null;
    const node = new ViewNode(entity, parent, graph.kindClass(entity));
    nodes.set(entity.id, node);
    const mode = context.childrenMode(entity);
    for (const child of graph.childrenOf(entity)) {
      const wanted =
        context.focused ||
        mode === 'all' ||
        (mode === 'scopes' && this.#isNamedScope(graph, child));
      if (!wanted) continue;
      const childNode = this.#build(graph, context, child, node, nodes);
      if (childNode !== null) node.children.push(childNode);
    }
    if (!context.focused) node.hidden = this.#hiddenCount(graph, context, node);
    return node;
  }

  /**
   * Whether a child is shown when its container shows only scopes. Scopes with
   * internal linkage, such as anonymous namespaces, are implementation detail:
   * their relations lift onto the container, and expanding it shows them.
   *
   * @param {Graph} graph The graph.
   * @param {Entity} child The child.
   * @return {boolean} True for a scope with external linkage.
   */
  #isNamedScope(graph, child) {
    return graph.kindClass(child) === 'scope' && child.linkage !== 'internal';
  }

  /**
   * Count the entities inside a box that are not shown and not excluded.
   *
   * @param {Graph} graph The graph.
   * @param {DeriveContext} context The state the view is built from.
   * @param {ViewNode} node The box.
   * @return {number} How many entities inside it are hidden.
   */
  #hiddenCount(graph, context, node) {
    const shown = (n) => n.children.reduce((sum, c) => sum + 1 + shown(c), 0);
    const all = graph
      .descendantsOf(node.entity)
      .filter((d) => !context.isExcluded(d) && !context.isAccessHidden(d)).length;
    return all - shown(node);
  }
}
