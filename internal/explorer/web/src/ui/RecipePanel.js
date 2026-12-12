import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { RelationSwatch } from './RelationSwatch.js';
import { RemoveRuleCommand } from '../state/RemoveRuleCommand.js';
import { SettingsCommand } from '../state/SettingsCommand.js';
import { ReplaceRecipeCommand } from '../state/ReplaceRecipeCommand.js';
import { Recipe } from '../recipe/Recipe.js';
import { CERTAINTY_ORDER } from '../model/Relation.js';

/**
 * Shows the recipe: the list of rules that shape the view, each removable, and
 * the settings for the whole view (which relations to draw, how certain they
 * must be, how heavy). Also undo, redo, reset and a link to share the view.
 */
export class RecipePanel extends Component {
  /** Provides the current view, to flag stale rules. @type {ViewService} */
  #views;

  /**
   * Create the panel.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {ViewService} views The current view.
   */
  constructor(root, store, bus, views) {
    super(root, store, bus);
    this.#views = views;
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
    this.root.append(this.#toolbar(), this.#rules(), this.#settings());
  }

  /**
   * Build the undo, redo, reset and share buttons.
   *
   * @return {HTMLElement} The buttons.
   */
  #toolbar() {
    return Dom.el(
      'div',
      { class: 'row-actions' },
      Dom.el('button', {
        text: 'Undo',
        disabled: !this.bus.canUndo,
        on: { click: () => this.bus.undo() },
      }),
      Dom.el('button', {
        text: 'Redo',
        disabled: !this.bus.canRedo,
        on: { click: () => this.bus.redo() },
      }),
      Dom.el('button', {
        text: 'Reset',
        on: { click: () => this.bus.execute(new ReplaceRecipeCommand(Recipe.empty())) },
      }),
      this.#copyButton(),
    );
  }

  /**
   * The button that copies the link to the current view. It says what
   * happened, and when the browser refuses the clipboard it shows the link
   * to copy by hand.
   *
   * @return {HTMLButtonElement} The button.
   */
  #copyButton() {
    const button = Dom.el('button', { text: 'Copy link' });
    const say = (text) => {
      button.textContent = text;
      setTimeout(() => (button.textContent = 'Copy link'), 1800);
    };
    button.addEventListener('click', async () => {
      const link = window.location.href;
      try {
        await navigator.clipboard.writeText(link);
        say('Copied');
      } catch {
        window.prompt('Copy this link:', link);
        say('Copy link');
      }
    });
    return button;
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
        text: 'No rules. Everything is shown by default: namespaces open, the rest collapsed.',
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

  /**
   * Build the settings controls.
   *
   * @return {HTMLElement} The controls.
   */
  #settings() {
    const graph = this.store.graph;
    const settings = this.store.recipe.settings;
    const present = [...new Set(graph.relations.map((r) => r.kind))];
    const byCategory = new Map();
    for (const kind of present) {
      const category = graph.relationCategory(kind);
      if (!byCategory.has(category)) byCategory.set(category, []);
      byCategory.get(category).push(kind);
    }
    const toggle = (list, value, on) =>
      on ? [...new Set([...list, value])] : list.filter((x) => x !== value);
    const box = (label, checked, onChange, swatch = null) =>
      Dom.el(
        'label',
        { class: 'check' },
        Dom.el('input', {
          type: 'checkbox',
          checked,
          on: { change: (e) => onChange(e.target.checked) },
        }),
        label,
        swatch,
      );
    return Dom.el(
      'div',
      { class: 'settings' },
      Dom.el('h4', { text: 'Relations' }),
      ...[...byCategory].map(([category, kinds]) =>
        Dom.el(
          'div',
          { class: 'group' },
          Dom.el('span', { class: 'muted', text: category }),
          ...kinds
            .sort()
            .map((k) =>
              box(
                graph.relationKinds[k]?.label ?? k,
                settings.relations.includes(k),
                (on) =>
                  this.bus.execute(
                    new SettingsCommand({ relations: toggle(settings.relations, k, on) }),
                  ),
                RelationSwatch.of(graph, k),
              ),
            ),
        ),
      ),
      ...(graph.entities.some((e) => e.access)
        ? [
            Dom.el('h4', { text: 'Members' }),
            Dom.el(
              'div',
              { class: 'group' },
              ...['public', 'protected', 'private'].map((level) =>
                box(level, settings.access.includes(level), (on) =>
                  this.bus.execute(new SettingsCommand({ access: toggle(settings.access, level, on) })),
                ),
              ),
            ),
          ]
        : []),
      Dom.el('h4', { text: 'Certainty' }),
      Dom.el(
        'div',
        { class: 'group' },
        ...CERTAINTY_ORDER.map((c) =>
          box(c, settings.certainty.includes(c), (on) =>
            this.bus.execute(new SettingsCommand({ certainty: toggle(settings.certainty, c, on) })),
          ),
        ),
      ),
      ...(graph.entities.some((e) => e.tags.includes('generated'))
        ? [
            box('Show generated entities (named by macros, such as test cases)', settings.showGenerated, (on) =>
              this.bus.execute(new SettingsCommand({ showGenerated: on })),
            ),
          ]
        : []),
      Dom.el(
        'label',
        { class: 'check' },
        'Hide edges lighter than ',
        Dom.el('input', {
          type: 'number',
          min: 1,
          value: settings.minWeight,
          on: {
            change: (e) =>
              this.bus.execute(
                new SettingsCommand({ minWeight: Math.max(1, Number(e.target.value) || 1) }),
              ),
          },
        }),
      ),
    );
  }
}
