import { RecipeCommand } from './RecipeCommand.js';
import { Matcher } from '../recipe/Matcher.js';
import { ExpandRule } from '../recipe/ExpandRule.js';
import { FocusRule } from '../recipe/FocusRule.js';
import { Recipe } from '../recipe/Recipe.js';
import { CollapseRule } from '../recipe/CollapseRule.js';
import { ViewDeriver } from '../derive/ViewDeriver.js';

/**
 * Makes an entity visible: expands the boxes around it that are not already
 * shown. Within a focus, it first tries reopening boxes that were collapsed
 * around the entity, which keeps the focus; only when the entity is outside
 * the focus are the focus rules dropped.
 */
export class RevealCommand extends RecipeCommand {
  /** The entity to reveal. @type {string} */
  #id;

  /** The view as it is now, to see which boxes are already shown. @type {View} */
  #view;

  /**
   * Create the command.
   *
   * @param {string} id The id of the entity to reveal.
   * @param {View} view The view as it is now.
   */
  constructor(id, view) {
    super();
    this.#id = id;
    this.#view = view;
  }

  /**
   * Add the rules that make the entity visible.
   *
   * @param {Recipe} recipe The current recipe.
   * @param {Graph} graph The graph being explored.
   * @return {Recipe} The recipe with the entity revealed.
   */
  change(recipe, graph) {
    const entity = graph.entity(this.#id);
    if (entity === null || this.#view.node(this.#id) !== null) return recipe;
    let next = recipe;
    if (this.#view.focused) {
      const around = new Set(graph.ancestorsOf(entity));
      const reopened = new Recipe(
        recipe.rules.filter(
          (r) => !(r instanceof CollapseRule && r.match.select(graph).some((a) => around.has(a))),
        ),
        recipe.settings,
      );
      if (new ViewDeriver().derive(graph, reopened).node(this.#id) !== null) return reopened;
      next = new Recipe(
        recipe.rules.filter((r) => !(r instanceof FocusRule)),
        recipe.settings,
      );
    }
    const chain = [...graph.ancestorsOf(entity)].reverse();
    const shownFrom = chain.findIndex((a) => this.#view.node(a.id) !== null);
    for (const a of chain.slice(Math.max(shownFrom, 0))) {
      next = next.withRule(new ExpandRule(new Matcher({ qname: a.qname }), 1));
    }
    return next;
  }
}
