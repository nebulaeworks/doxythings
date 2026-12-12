import { RecipeCommand } from './RecipeCommand.js';
import { RevealCommand } from './RevealCommand.js';
import { Matcher } from '../recipe/Matcher.js';
import { CollapseRule } from '../recipe/CollapseRule.js';
import { ExpandRule } from '../recipe/ExpandRule.js';
import { OutlineRule } from '../recipe/OutlineRule.js';

/**
 * Puts a box in one of its states: closed, showing only the namespaces inside
 * it, or showing everything directly inside it. Opening an entity that is not
 * shown makes it visible first.
 */
export class OpenCommand extends RecipeCommand {
  /** The entity. @type {string} */
  #id;

  /** The view as it is now. @type {View} */
  #view;

  /** The state wanted: "none", "scopes" or "all". @type {string} */
  #state;

  /**
   * Create the command.
   *
   * @param {string} id The entity's id.
   * @param {View} view The view as it is now.
   * @param {string} state "none", "scopes" or "all".
   */
  constructor(id, view, state) {
    super();
    this.#id = id;
    this.#view = view;
    this.#state = state;
  }

  /**
   * Add the rule for the state, after revealing the entity if it opens.
   *
   * @param {Recipe} recipe The current recipe.
   * @param {Graph} graph The graph being explored.
   * @return {Recipe} The new recipe.
   */
  change(recipe, graph) {
    const entity = graph.entity(this.#id);
    if (entity === null) return recipe;
    const where = new Matcher({ qname: entity.qname });
    if (this.#state === 'none') return recipe.withRule(new CollapseRule(where));
    const revealed = new RevealCommand(this.#id, this.#view).change(recipe, graph);
    return revealed.withRule(this.#state === 'scopes' ? new OutlineRule(where) : new ExpandRule(where, 1));
  }
}
