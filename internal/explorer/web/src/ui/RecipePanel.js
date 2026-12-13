import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { RemoveRuleCommand } from '../state/RemoveRuleCommand.js';

/**
 * Shows the recipe: the steps that shaped the view (opening, closing,
 * focusing, excluding), each removable. The filters over the whole picture
 * live in the toolbar's FilterPanel, and going back and forward through the
 * steps is the browser's Back and Forward.
 */
export class RecipePanel extends Component {
  /** Provides the current view, to flag stale rules. @type {ViewService} */
  #views;

  /** The section heading, which shows how many steps there are. @type {?HTMLElement} */
  #summary;

  /**
   * Create the panel.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {ViewService} views The current view.
   * @param {?HTMLElement} [summary] The section heading to keep up to date.
   */
  constructor(root, store, bus, views, summary = null) {
    super(root, store, bus);
    this.#views = views;
    this.#summary = summary;
  }

  /**
   * Draw the panel from the current recipe.
   *
   * @param {{recipe: boolean, selection: boolean}} change What changed.
   */
  update(change) {
    if (change.recipe) this.render();
  }

  /**
   * Draw the panel.
   */
  render() {
    Dom.clear(this.root);
    this.root.append(this.#rules());
    const count = this.store.recipe.rules.length;
    if (this.#summary) this.#summary.textContent = count ? `Recipe (${count})` : 'Recipe';
  }

  /**
   * Build the list of rules.
   *
   * @return {HTMLElement} The list.
   */
  #rules() {
    const rules = this.store.recipe.rules;
    const stale = new Set(this.#views.view.stale);
    if (rules.length === 0)
      return Dom.el('p', {
        class: 'muted',
        text: 'No steps yet. Namespaces start open and everything else closed.',
      });
    return Dom.el(
      'ol',
      { class: 'rules' },
      ...rules.map((rule, i) =>
        Dom.el(
          'li',
          { class: stale.has(rule) ? 'stale' : '' },
          Dom.el('span', {
            text: rule.describe(),
            attrs: { title: stale.has(rule) ? 'This rule matches nothing in the graph' : '' },
          }),
          stale.has(rule) ? Dom.el('span', { class: 'warn', text: ' stale' }) : null,
          Dom.el('button', {
            text: '×',
            attrs: { 'aria-label': `Remove rule ${rule.describe()}` },
            on: { click: () => this.bus.execute(new RemoveRuleCommand(i)) },
          }),
        ),
      ),
    );
  }
}
