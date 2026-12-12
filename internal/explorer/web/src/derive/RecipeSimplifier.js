import { PHASE } from '../recipe/Rule.js';
import { Recipe } from '../recipe/Recipe.js';
import { ViewDeriver } from './ViewDeriver.js';

/**
 * Keeps a recipe down to the steps that matter: a rule that opens, closes,
 * focuses or excludes is dropped when the view is the same without it. So
 * "expand X" followed later by "collapse X" leaves only what still makes a
 * difference, and expanding boxes that a later focus hides anyway leaves only
 * the focus.
 *
 * Whether a rule matters is decided by deriving the view with and without
 * it, so a rule that changes something is never lost. Excluding is treated
 * as a switch the user may turn back: a rule about something excluded still
 * matters if it would change the view once the exclusion is lifted, so
 * including an entity again brings it back as it was. A focus is not: the
 * boxes it makes irrelevant are dropped. Rules are tried
 * earliest first: when two rules do the same job, the later one, which the
 * user chose more recently, stays.
 *
 * Per-entity overrides of relation kinds and member access are left alone,
 * even when they change nothing at the moment: they are settings for an
 * entity, which should outlast a change of the global settings, and dropping
 * one the moment it is ticked would make the tick undo itself.
 */
export class RecipeSimplifier {
  /** The phases whose rules are dropped when they change nothing. @type {Set<number>} */
  static PRUNED = new Set([PHASE.SCOPE, PHASE.FOCUS, PHASE.EXCLUDE]);

  /** Derives views to compare. @type {ViewDeriver} */
  #deriver = new ViewDeriver();

  /**
   * Simplify a recipe.
   *
   * @param {Recipe} recipe The recipe.
   * @param {Graph} graph The graph being explored.
   * @return {Recipe} The recipe without the rules that change nothing.
   */
  simplify(recipe, graph) {
    const target = this.#signature(graph, recipe);
    let current = recipe;
    for (const rule of recipe.rules) {
      if (!RecipeSimplifier.PRUNED.has(rule.phase)) continue;
      const without = new Recipe(
        current.rules.filter((r) => r !== rule),
        current.settings,
      );
      if (this.#signature(graph, without) === target) current = without;
    }
    return current;
  }

  /**
   * What a recipe shows, and would show with every exclusion lifted: every
   * box, the box it is in and what its marks say, and every line.
   *
   * @param {Graph} graph The graph.
   * @param {Recipe} recipe The recipe.
   * @return {string} A text that two recipes share exactly when they draw
   * the same pictures.
   */
  #signature(graph, recipe) {
    const shown = this.#picture(graph, recipe);
    if (!recipe.rules.some((r) => r.phase === PHASE.EXCLUDE)) return `${shown}\n\n${shown}`;
    const included = new Recipe(
      recipe.rules.filter((r) => r.phase !== PHASE.EXCLUDE),
      recipe.settings,
    );
    return `${shown}\n\n${this.#picture(graph, included)}`;
  }

  /**
   * What a recipe draws.
   *
   * @param {Graph} graph The graph.
   * @param {Recipe} recipe The recipe.
   * @return {string} The boxes and lines, as text.
   */
  #picture(graph, recipe) {
    const view = this.#deriver.derive(graph, recipe);
    const nodes = [...view.nodes.values()].map(
      (n) => `${n.id}\u0000${n.parent?.id ?? ''}\u0000${n.hidden}\u0000${n.closedInside}`,
    );
    const edges = view.edges.map((e) => `${e.id}\u0000${e.weight}`);
    return [...nodes.sort(), '', ...edges.sort()].join('\n');
  }
}
