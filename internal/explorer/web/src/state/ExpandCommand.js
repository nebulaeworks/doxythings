import { RecipeCommand } from './RecipeCommand.js';
import { RevealCommand } from './RevealCommand.js';
import { Matcher } from '../recipe/Matcher.js';
import { ExpandRule } from '../recipe/ExpandRule.js';

/**
 * Shows the contents of an entity, first making the entity itself visible if
 * it is not: expanding something that cannot be seen would otherwise do
 * nothing.
 */
export class ExpandCommand extends RecipeCommand {
  /** The entity to expand. @type {string} */
  #id;

  /** The view as it is now, to see what is already shown. @type {View} */
  #view;

  /** How many levels of contents to show. @type {number} */
  #depth;

  /**
   * Create the command.
   *
   * @param {string} id The id of the entity to expand.
   * @param {View} view The view as it is now.
   * @param {number} [depth] How many levels of contents to show.
   */
  constructor(id, view, depth = 1) {
    super();
    this.#id = id;
    this.#view = view;
    this.#depth = depth;
  }

  /**
   * Add the rules that reveal the entity and expand it.
   *
   * @param {Recipe} recipe The current recipe.
   * @param {Graph} graph The graph being explored.
   * @return {Recipe} The recipe with the entity revealed and expanded.
   */
  change(recipe, graph) {
    const revealed = new RevealCommand(this.#id, this.#view).change(recipe, graph);
    const entity = graph.entity(this.#id);
    return revealed.withRule(new ExpandRule(new Matcher({ qname: entity.qname }), this.#depth));
  }
}
