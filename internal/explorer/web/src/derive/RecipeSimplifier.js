import { PHASE } from '../recipe/Rule.js';
import { Recipe } from '../recipe/Recipe.js';
import { ViewDeriver } from './ViewDeriver.js';

/**
 * Keeps a recipe down to the steps that matter. When a change adds a rule
 * that opens or closes an entity, earlier rules that open or close the same
 * entity are dropped if the view stays the same without them: "expand X"
 * followed later by "collapse X" leaves only what still makes a difference.
 * If dropping them makes the new rule pointless too, it goes as well, so
 * opening a class and closing it again leaves no trace.
 *
 * Whether a rule matters is decided by deriving the view with and without
 * it, so a rule that changes nothing is never kept, and one that does is
 * never lost. A collapse can matter on its own: a namespace shows the
 * namespaces inside it unless it is collapsed.
 */
export class RecipeSimplifier {
  /** Derives views to compare. @type {ViewDeriver} */
  #deriver = new ViewDeriver();

  /**
   * Simplify a recipe after a change.
   *
   * @param {Recipe} before The recipe before the change.
   * @param {Recipe} after The recipe the change made.
   * @param {Graph} graph The graph being explored.
   * @return {Recipe} after, without the rules the change made redundant.
   */
  simplify(before, after, graph) {
    const added = after.rules.filter((r) => r.phase === PHASE.SCOPE && !before.rules.includes(r));
    if (added.length === 0) return after;
    let recipe = after;
    const target = this.#signature(graph, recipe);
    for (const rule of added) {
      const key = JSON.stringify(rule.match);
      const same = (r) => r !== rule && r.phase === PHASE.SCOPE && JSON.stringify(r.match) === key;
      const at = recipe.rules.indexOf(rule);
      const earlier = recipe.rules.filter((r, i) => i < at && same(r));
      if (earlier.length === 0) continue;
      let dropped = false;
      const all = this.#without(recipe, earlier);
      if (this.#signature(graph, all) === target) {
        recipe = all;
        dropped = true;
      } else {
        for (const r of earlier) {
          const one = this.#without(recipe, [r]);
          if (this.#signature(graph, one) === target) {
            recipe = one;
            dropped = true;
          }
        }
      }
      if (!dropped) continue;
      const bare = this.#without(recipe, [rule]);
      if (this.#signature(graph, bare) === target) recipe = bare;
    }
    return recipe;
  }

  /**
   * A recipe without some of its rules.
   *
   * @param {Recipe} recipe The recipe.
   * @param {Rule[]} rules The rules to leave out.
   * @return {Recipe} The recipe without them.
   */
  #without(recipe, rules) {
    return new Recipe(
      recipe.rules.filter((r) => !rules.includes(r)),
      recipe.settings,
    );
  }

  /**
   * What a recipe shows: every box and the box it is in.
   *
   * @param {Graph} graph The graph.
   * @param {Recipe} recipe The recipe.
   * @return {string} A text that two recipes share exactly when they show
   * the same boxes in the same places.
   */
  #signature(graph, recipe) {
    const view = this.#deriver.derive(graph, recipe);
    return [...view.nodes.values()]
      .map((n) => `${n.id}\u0000${n.parent?.id ?? ''}`)
      .sort()
      .join('\n');
  }
}
