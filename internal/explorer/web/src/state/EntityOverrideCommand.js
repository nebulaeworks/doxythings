import { RecipeCommand } from './RecipeCommand.js';
import { Matcher } from '../recipe/Matcher.js';
import { RelationsRule } from '../recipe/RelationsRule.js';
import { AccessRule } from '../recipe/AccessRule.js';

/**
 * Sets, for one entity, whether a relation kind or an access level follows
 * the recipe's global settings or is forced on or off. The entity keeps a
 * single rule for each; the rule goes away when nothing is overridden.
 */
export class EntityOverrideCommand extends RecipeCommand {
  /** What is overridden: "relations" or "access". @type {string} */
  #what;

  /** The entity's qualified name. @type {string} */
  #qname;

  /** The relation kind or access level. @type {string} */
  #key;

  /** "inherit", "show" or "hide". @type {string} */
  #value;

  /**
   * Create the command.
   *
   * @param {string} what "relations" or "access".
   * @param {string} qname The entity's qualified name.
   * @param {string} key The relation kind or access level.
   * @param {string} value "inherit" to follow the global setting, "show" or "hide".
   */
  constructor(what, qname, key, value) {
    super();
    this.#what = what;
    this.#qname = qname;
    this.#key = key;
    this.#value = value;
  }

  /**
   * The rule class for what is overridden.
   *
   * @param {string} what "relations" or "access".
   * @return {Function} RelationsRule or AccessRule.
   */
  static ruleClass(what) {
    return what === 'relations' ? RelationsRule : AccessRule;
  }

  /**
   * Find an entity's override rule.
   *
   * @param {Recipe} recipe The recipe.
   * @param {string} what "relations" or "access".
   * @param {string} qname The entity's qualified name.
   * @return {number} The rule's index, or -1.
   */
  static find(recipe, what, qname) {
    const Rule = EntityOverrideCommand.ruleClass(what);
    return recipe.rules.findIndex(
      (r) => r instanceof Rule && JSON.stringify(r.match.toJSON()) === JSON.stringify({ qname }),
    );
  }

  /**
   * Whether a relation kind or access level is on for an entity: the global
   * setting, then every override on the entity and on what contains it, in
   * rule order.
   *
   * @param {Recipe} recipe The recipe.
   * @param {Graph} graph The graph.
   * @param {Entity} entity The entity.
   * @param {string} what "relations" or "access".
   * @param {string} key The relation kind or access level.
   * @param {boolean} [includeOwn] Whether to count the entity's own override;
   * false gives what it would inherit.
   * @return {boolean} True when the kind or level counts for the entity.
   */
  static effective(recipe, graph, entity, what, key, includeOwn = true) {
    const settings = recipe.settings;
    let on = (what === 'relations' ? settings.relations : settings.access).includes(key);
    const chain = new Set([entity, ...graph.ancestorsOf(entity)]);
    const Rule = EntityOverrideCommand.ruleClass(what);
    const own = EntityOverrideCommand.find(recipe, what, entity.qname);
    recipe.rules.forEach((rule, i) => {
      if (!(rule instanceof Rule) || (!includeOwn && i === own)) return;
      if (!rule.match.select(graph).some((e) => chain.has(e))) return;
      if (rule.show.includes(key)) on = true;
      if (rule.hide.includes(key)) on = false;
    });
    return on;
  }

  /**
   * The override that makes a kind or level take the wanted state for an entity.
   *
   * @param {Recipe} recipe The recipe.
   * @param {Graph} graph The graph.
   * @param {Entity} entity The entity.
   * @param {string} what "relations" or "access".
   * @param {string} key The relation kind or access level.
   * @param {boolean} wanted Whether it should count.
   * @return {string} "inherit" when the entity would get it anyway, else "show" or "hide".
   */
  static valueFor(recipe, graph, entity, what, key, wanted) {
    const inherited = EntityOverrideCommand.effective(recipe, graph, entity, what, key, false);
    if (wanted === inherited) return 'inherit';
    return wanted ? 'show' : 'hide';
  }

  /**
   * Change the override.
   *
   * @param {Recipe} recipe The recipe.
   * @return {Recipe} The recipe with the override changed.
   */
  change(recipe) {
    const Rule = EntityOverrideCommand.ruleClass(this.#what);
    const at = EntityOverrideCommand.find(recipe, this.#what, this.#qname);
    const current = at >= 0 ? recipe.rules[at] : null;
    const show = new Set(current?.show ?? []);
    const hide = new Set(current?.hide ?? []);
    show.delete(this.#key);
    hide.delete(this.#key);
    if (this.#value === 'show') show.add(this.#key);
    if (this.#value === 'hide') hide.add(this.#key);
    if (show.size === 0 && hide.size === 0) return at >= 0 ? recipe.withoutRule(at) : recipe;
    const rule = new Rule(new Matcher({ qname: this.#qname }), [...show], [...hide]);
    return at >= 0 ? recipe.withRuleAt(at, rule) : recipe.withRule(rule);
  }
}
