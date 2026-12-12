import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { Matcher } from '../recipe/Matcher.js';
import { CollapseRule } from '../recipe/CollapseRule.js';
import { ExcludeRule } from '../recipe/ExcludeRule.js';
import { FocusRule } from '../recipe/FocusRule.js';
import { AddRuleCommand } from '../state/AddRuleCommand.js';
import { EntityOverrideCommand } from '../state/EntityOverrideCommand.js';
import { ExpandCommand } from '../state/ExpandCommand.js';
import { ReplaceRecipeCommand } from '../state/ReplaceRecipeCommand.js';
import { SelectCommand } from '../state/SelectCommand.js';

/**
 * The menu that opens when an entity is right-clicked, in the tree or on the
 * canvas. Its items are the same controls the entity panel offers, plus
 * selection and documentation.
 */
export class ContextMenu extends Component {
  /** Shows documentation in a modal. @type {DocModal} */
  #docs;

  /** Provides the current view. @type {ViewService} */
  #views;

  /** The entity the menu is open for. @type {?string} */
  #id = null;

  /** The expanded group, "relations" or "access", or null. @type {?string} */
  #expanded = null;


  /**
   * Create the menu.
   *
   * @param {HTMLElement} root The element the menu is drawn in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {DocModal} docs Shows documentation.
   * @param {ViewService} views The current view.
   */
  constructor(root, store, bus, docs, views) {
    super(root, store, bus);
    this.#docs = docs;
    this.#views = views;
    document.addEventListener('click', () => this.close());
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
  }

  /**
   * Nothing to draw until the menu is opened.
   */
  render() {
    this.close();
  }

  /**
   * Respond to a change in the store by closing the menu.
   */
  update() {
    this.close();
  }

  /**
   * Open the menu for an entity.
   *
   * @param {string} id The entity's id.
   * @param {number} x The horizontal position, in window coordinates.
   * @param {number} y The vertical position, in window coordinates.
   */
  open(id, x, y) {
    this.#id = id;
    this.#expanded = null;
    this.#place(x, y);
  }

  /**
   * Draw the menu for the current entity and put it where the click was.
   *
   * @param {number} x The horizontal position, in window coordinates.
   * @param {number} y The vertical position, in window coordinates.
   */
  #place(x, y) {
    this.#draw();
    this.root.hidden = false;
    const box = this.root.getBoundingClientRect();
    this.root.style.left = `${Math.max(4, Math.min(x, window.innerWidth - box.width - 8))}px`;
    this.root.style.top = `${Math.max(4, Math.min(y, window.innerHeight - box.height - 8))}px`;
  }

  /**
   * Build the menu's items.
   */
  #draw() {
    const id = this.#id;
    const graph = this.store.graph;
    const entity = graph.entity(id);
    const view = this.#views.view;
    const where = new Matcher({ qname: entity.qname });
    const add = (rule) => () => this.bus.execute(new AddRuleCommand(rule));
    const reason = view.hiddenReason(entity);
    const exclusion =
      reason === 'excluded'
        ? ['Include', () => this.#include(entity)]
        : [
            'Exclude',
            add(new ExcludeRule(where)),
            reason !== null,
            'It is already hidden, or something that contains it is excluded.',
          ];
    const items = [
      this.store.selection.has(id)
        ? ['Remove from selection', () => this.bus.execute(new SelectCommand(id, 'toggle'))]
        : ['Select', () => this.bus.execute(new SelectCommand(id))],
      [
        'Add to selection',
        () => this.bus.execute(new SelectCommand(id, 'toggle')),
        this.store.selection.has(id),
      ],
      null,
      [
        'Expand',
        () => this.bus.execute(new ExpandCommand(id, view, 1)),
        graph.childrenOf(entity).length === 0,
      ],
      ['Collapse', add(new CollapseRule(where)), graph.childrenOf(entity).length === 0],
      ['Focus: neighbours', add(new FocusRule(where, null, 'both', 1))],
      ['Focus: 2 hops', add(new FocusRule(where, null, 'both', 2))],
      exclusion,
      null,
      ...this.#section('relations', 'Relations here', this.#relationKinds(), entity),
      ...(graph.descendantsOf(entity).some((d) => d.access)
        ? this.#section('access', 'Members shown here', ['public', 'protected', 'private'], entity)
        : []),
      null,
      [
        'Show documentation',
        () => this.#docs.open(entity),
        !entity.doc?.href || !this.#docs.available,
        'This entity has no documentation link. Build the explorer with --tagfile and --docs.',
      ],
      ['Copy qualified name', () => navigator.clipboard?.writeText(entity.qname)],
    ];
    Dom.clear(this.root);
    let lastWasRule = true;
    for (const item of items) {
      if (item === null) {
        if (!lastWasRule) this.root.append(Dom.el('hr'));
        lastWasRule = true;
        continue;
      }
      lastWasRule = false;
      this.root.append(this.#button(item));
    }
  }

  /**
   * Build one menu item.
   *
   * @param {Array} item [label, action, disabled, why, options]: options may
   * hold `checked`, `indent` and `keepOpen`.
   * @return {HTMLButtonElement} The button.
   */
  #button(item) {
    const [label, action, disabled, why, options = {}] = item;
    const checkable = options.checked !== undefined;
    return Dom.el('button', {
      text: checkable ? `${options.checked ? '✓' : '\u2003'} ${label}` : label,
      class: options.indent ? 'indent' : '',
      disabled: Boolean(disabled),
      attrs: {
        role: checkable ? 'menuitemcheckbox' : 'menuitem',
        ...(checkable ? { 'aria-checked': String(options.checked) } : {}),
        ...(options.expanded !== undefined ? { 'aria-expanded': String(options.expanded) } : {}),
        ...(disabled && why ? { title: why } : {}),
      },
      on: {
        click: (e) => {
          e.stopPropagation();
          if (!options.keepOpen) this.close();
          action();
        },
      },
    });
  }

  /**
   * An expandable group of on/off items for one entity: relation kinds or
   * access levels. Each item shows whether the kind or level counts for the
   * entity now and, when clicked, flips that for this entity alone.
   *
   * @param {string} what "relations" or "access".
   * @param {string} title The group's heading.
   * @param {string[]} keys The relation kinds or access levels.
   * @param {Entity} entity The entity.
   * @return {Array[]} The heading item, then the items when it is open.
   */
  #section(what, title, keys, entity) {
    const graph = this.store.graph;
    const recipe = this.store.recipe;
    const open = this.#expanded === what;
    const heading = [
      `${title} ${open ? '▾' : '▸'}`,
      () => {
        this.#expanded = open ? null : what;
        this.#draw();
      },
      false,
      '',
      { keepOpen: true, expanded: open },
    ];
    if (!open) return [heading];
    const rows = keys.map((key) => {
      const on = EntityOverrideCommand.effective(recipe, graph, entity, what, key);
      const label = what === 'relations' ? (graph.relationKinds[key]?.label ?? key) : key;
      return [
        label,
        () =>
          this.bus.execute(
            new EntityOverrideCommand(
              what,
              entity.qname,
              key,
              EntityOverrideCommand.valueFor(recipe, graph, entity, what, key, !on),
            ),
          ),
        false,
        '',
        { checked: on, indent: true },
      ];
    });
    const own = EntityOverrideCommand.find(recipe, what, entity.qname);
    const reset = [
      'Back to inherited',
      () => this.#clear(what, entity),
      own < 0,
      'Nothing is overridden for this entity.',
      { indent: true },
    ];
    return [heading, ...rows, reset];
  }

  /**
   * The relation kinds in the graph.
   *
   * @return {string[]} The kinds, sorted.
   */
  #relationKinds() {
    return [...new Set(this.store.graph.relations.map((r) => r.kind))].sort();
  }

  /**
   * Remove an entity's overrides of one sort.
   *
   * @param {string} what "relations" or "access".
   * @param {Entity} entity The entity.
   */
  #clear(what, entity) {
    let recipe = this.store.recipe;
    const at = EntityOverrideCommand.find(recipe, what, entity.qname);
    if (at >= 0) recipe = recipe.withoutRule(at);
    this.bus.execute(new ReplaceRecipeCommand(recipe));
  }

  /**
   * Take an entity out of every exclude rule that excludes it.
   *
   * @param {Entity} entity The entity.
   */
  #include(entity) {
    const graph = this.store.graph;
    let recipe = this.store.recipe;
    for (let i = recipe.rules.length - 1; i >= 0; i--) {
      const rule = recipe.rules[i];
      if (rule instanceof ExcludeRule && rule.match.select(graph).includes(entity))
        recipe = recipe.withoutRule(i);
    }
    this.bus.execute(new ReplaceRecipeCommand(recipe));
  }

  /**
   * Close the menu.
   */
  close() {
    this.root.hidden = true;
  }
}
