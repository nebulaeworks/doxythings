import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { ExcludeRule } from '../recipe/ExcludeRule.js';
import { RemoveRuleCommand } from '../state/RemoveRuleCommand.js';
import { ReplaceRecipeCommand } from '../state/ReplaceRecipeCommand.js';

/**
 * Lists what the recipe excludes, each with a button to include it again, so
 * an exclusion never has to be hunted for in the rule list.
 */
export class ExclusionList extends Component {
  /** The section heading, which shows how many exclusions there are. @type {HTMLElement} */
  #summary;

  /**
   * Create the list.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {HTMLElement} summary The section heading to keep up to date.
   */
  constructor(root, store, bus, summary) {
    super(root, store, bus);
    this.#summary = summary;
  }

  /**
   * Draw the list from the recipe's exclude rules.
   */
  render() {
    const recipe = this.store.recipe;
    const graph = this.store.graph;
    const label = (rule) => rule.match.describe().replace(/^qname /, '');
    const excluded = recipe.rules
      .map((rule, index) => ({ rule, index }))
      .filter(({ rule }) => rule instanceof ExcludeRule);
    this.#summary.textContent = excluded.length ? `Excluded (${excluded.length})` : 'Excluded';
    Dom.clear(this.root);
    if (excluded.length === 0) {
      Dom.append(
        this.root,
        Dom.el('p', {
          class: 'muted',
          text: 'Nothing is excluded. Right-click a box and choose Exclude, or click its eye in the entity list, to hide it and what is inside it.',
        }),
      );
      return;
    }
    Dom.append(
      this.root,
      Dom.el(
        'ul',
        { class: 'excluded' },
        ...excluded.map(({ rule, index }) => {
          const count = rule.match.select(graph).length;
          return Dom.el(
            'li',
            {},
            Dom.el(
              'span',
              { class: 'what' },
              Dom.el('span', { text: label(rule) }),
              Dom.el('span', {
                class: count === 0 ? 'warn' : 'muted',
                text: count === 0 ? ' matches nothing' : ` ${count} ${count === 1 ? 'entity' : 'entities'}`,
              }),
            ),
            Dom.el('button', {
              text: 'Include',
              attrs: { 'aria-label': `Include ${label(rule)} again` },
              on: { click: () => this.bus.execute(new RemoveRuleCommand(index)) },
            }),
          );
        }),
      ),
      excluded.length > 1
        ? Dom.el('button', {
            text: 'Include all',
            on: { click: () => this.bus.execute(new ReplaceRecipeCommand(this.#withoutExclusions())) },
          })
        : null,
    );
  }

  /**
   * The recipe with every exclude rule taken out, so one undo brings them back.
   *
   * @return {Recipe} The recipe without exclusions.
   */
  #withoutExclusions() {
    let recipe = this.store.recipe;
    for (let i = recipe.rules.length - 1; i >= 0; i--)
      if (recipe.rules[i] instanceof ExcludeRule) recipe = recipe.withoutRule(i);
    return recipe;
  }
}
