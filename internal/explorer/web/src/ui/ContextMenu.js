import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { Matcher } from '../recipe/Matcher.js';
import { ExcludeRule } from '../recipe/ExcludeRule.js';
import { FocusRule } from '../recipe/FocusRule.js';
import { AddRuleCommand } from '../state/AddRuleCommand.js';
import { FocusCommand } from '../state/FocusCommand.js';
import { FocusDefaults } from '../state/FocusDefaults.js';
import { EntityOverrideCommand } from '../state/EntityOverrideCommand.js';
import { ExpandCommand } from '../state/ExpandCommand.js';
import { OpenCommand } from '../state/OpenCommand.js';
import { Openness } from '../derive/Openness.js';
import { ReplaceRecipeCommand } from '../state/ReplaceRecipeCommand.js';
import { SelectCommand } from '../state/SelectCommand.js';

/**
 * The menu that opens when an entity is right-clicked, in the tree or on the
 * canvas. It holds every action on entities: selecting, opening and closing,
 * focusing, excluding, the per-entity relation and member overrides, and
 * documentation. Right-clicking one of several selected entities acts on all
 * of them.
 *
 * The menu and each submenu are separate panels on a layer above the page.
 * A panel never reaches past the bottom of the window: a longer one scrolls.
 * Submenus open when the pointer rests on their item for half a second, or
 * at once on a click or the right arrow key. Ticking an item that is one of
 * several choices, such as a relation kind, keeps the menu open so more can
 * be ticked; the menu redraws itself to show the new state.
 */
export class ContextMenu extends Component {
  /** How long the pointer rests on an item before its submenu opens or another closes. @type {number} */
  static HOVER_MS = 500;

  /**
   * An item of the menu. A null item is a separator.
   *
   * @typedef {{label: string, action: ?function(): void, disabled: boolean,
   *   why: string, title: ?string, checked: ?boolean, radio: boolean, keepOpen: boolean,
   *   key: ?string, submenu: ?function(): Array<?MenuItem>}} MenuItem
   */

  /** Shows documentation in a modal. @type {DocModal} */
  #docs;

  /** Provides the current view. @type {ViewService} */
  #views;

  /** The entity the menu was opened on. @type {?string} */
  #id = null;

  /** The submenus open, by the key of the item that opened each, outermost first. @type {string[]} */
  #path = [];

  /** The panels drawn: the menu itself, then each open submenu. @type {HTMLElement[]} */
  #panels = [];

  /** Where the menu was opened, in window coordinates. @type {{x: number, y: number}} */
  #at = { x: 0, y: 0 };

  /** A submenu waiting to open or close while the pointer rests. @type {?number} */
  #timer = null;

  /** The choices a new focus starts with. @type {FocusDefaults} */
  #focus;

  /** Shows a class's inside view. @type {?InsideView} */
  #inside;

  /** Shows a function's code and flowchart. @type {?CodeView} */
  #code;

  /**
   * Create the menu.
   *
   * @param {HTMLElement} root The layer the menu's panels are drawn on.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {DocModal} docs Shows documentation.
   * @param {ViewService} views The current view.
   * @param {?InsideView} [inside] Shows a class's inside view; null offers
   * none.
   * @param {?CodeView} [code] Shows a function's code and flowchart; null
   * offers neither.
   * @param {FocusDefaults} [focus] The choices a new focus starts with.
   */
  constructor(root, store, bus, docs, views, inside = null, code = null, focus = new FocusDefaults()) {
    super(root, store, bus);
    this.#focus = focus;
    this.#docs = docs;
    this.#views = views;
    this.#inside = inside;
    this.#code = code;
    document.addEventListener('click', () => this.close());
    document.addEventListener('keydown', (e) => {
      if (this.root.hidden) return;
      if (e.key === 'Escape') this.close();
      else if (e.key === 'ArrowLeft' && this.#path.length > 0) this.#closeFrom(this.#path.length);
    });
    root.addEventListener('click', (e) => e.stopPropagation());
  }

  /**
   * Nothing to draw until the menu is opened.
   */
  render() {
    this.close();
  }

  /**
   * Redraw the open menu after a change, so ticks show the new state. The
   * open submenus stay open.
   */
  update() {
    if (this.root.hidden || this.#id === null) return;
    if (this.store.graph.entity(this.#id) === null) this.close();
    else this.#redraw();
  }

  /**
   * Open the menu for an entity.
   *
   * @param {string} id The entity's id.
   * @param {number} x The horizontal position, in window coordinates.
   * @param {number} y The vertical position, in window coordinates.
   * @param {?string} [submenu] A submenu to open straight away, such as
   * "relations" or "access".
   */
  open(id, x, y, submenu = null) {
    this.#id = id;
    this.#path = submenu ? [submenu] : [];
    this.#at = { x, y };
    this.root.hidden = false;
    this.#redraw();
  }

  /**
   * Close the menu and its submenus.
   */
  close() {
    this.#cancelTimer();
    this.#path = [];
    this.root.hidden = true;
    Dom.clear(this.root);
    this.#panels = [];
  }

  /**
   * Draw the menu and reopen the submenus that were open.
   */
  #redraw() {
    this.#cancelTimer();
    const scroll = this.#panels.map((p) => p.scrollTop);
    Dom.clear(this.root);
    this.#panels = [];
    const panel = this.#panel(this.#items(), 0);
    const size = panel.getBoundingClientRect();
    ContextMenu.#placeAt(panel, Math.min(this.#at.x, window.innerWidth - size.width - 8), this.#at.y, size);
    panel.restoreScroll(scroll[0] ?? 0);
    const path = this.#path;
    this.#path = [];
    for (const key of path) {
      const button = this.#panels[this.#panels.length - 1].querySelector(
        `:scope > button[data-key="${CSS.escape(key)}"]`,
      );
      if (!button) break;
      this.#openSubmenu(button, this.#panels.length - 1);
      this.#panels[this.#panels.length - 1].restoreScroll(scroll[this.#panels.length - 1] ?? 0);
    }
  }

  /**
   * Make a panel of items and put it on the layer.
   *
   * @param {Array<?MenuItem>} items The items.
   * @param {number} level 0 for the menu, 1 for its submenus, and so on.
   * @return {HTMLElement} The panel, not yet placed.
   */
  #panel(items, level) {
    const panel = Dom.el('div', { class: level === 0 ? 'menu' : 'menu submenu', attrs: { role: 'menu' } });
    panel.addEventListener('mouseenter', () => this.#cancelTimer());
    // A submenu stays beside the item that opened it, so it closes when that item scrolls away.
    let last = 0;
    panel.addEventListener('scroll', () => {
      if (Math.abs(panel.scrollTop - last) < 1) return; // put back after a redraw
      last = panel.scrollTop;
      this.#closeFrom(level + 1);
    });
    panel.restoreScroll = (top) => {
      last = top;
      panel.scrollTop = top;
    };
    this.#fill(panel, items, level);
    this.root.append(panel);
    this.#panels.push(panel);
    return panel;
  }

  /**
   * Put a panel at a place in the window, keeping it inside the window. A
   * panel taller than the window starts at the top and scrolls.
   *
   * @param {HTMLElement} panel The panel.
   * @param {number} x The left edge wanted.
   * @param {number} y The top edge wanted.
   * @param {DOMRect} size The panel's size.
   */
  static #placeAt(panel, x, y, size) {
    panel.style.left = `${Math.max(4, x)}px`;
    panel.style.top = `${Math.max(4, Math.min(y, window.innerHeight - size.height - 8))}px`;
  }

  /**
   * The entities the menu acts on: the one right-clicked, or the whole
   * selection when it is part of a selection of several.
   *
   * @return {Entity[]} The entities.
   */
  #targets() {
    const graph = this.store.graph;
    const ids = this.store.selection.ids;
    if (ids.length > 1 && ids.includes(this.#id))
      return ids.map((i) => graph.entity(i)).filter((e) => e !== null);
    return [graph.entity(this.#id)];
  }

  /**
   * The menu's items for the entity, or the entities, it acts on.
   *
   * @return {Array<?MenuItem>} The items.
   */
  #items() {
    const graph = this.store.graph;
    const entity = graph.entity(this.#id);
    const targets = this.#targets();
    const several = targets.length > 1;
    const view = this.#views.view;
    const where = (e) => new Matcher({ qname: e.qname });
    const all = (make) => () => targets.forEach((e) => this.bus.execute(make(e)));
    const empty = targets.every((e) => graph.childrenOf(e).length === 0);
    const reason = view.hiddenReason(entity);
    const selected = this.store.selection.has(entity.id);
    const items = [
      several ? ContextMenu.#heading(`${targets.length} selected`) : null,
      selected
        ? this.#item('Remove from selection', () => this.bus.execute(new SelectCommand(entity.id, 'toggle')))
        : this.#item('Select', () => this.bus.execute(new SelectCommand(entity.id))),
      this.#item('Add to selection', () => this.bus.execute(new SelectCommand(entity.id, 'toggle')), {
        disabled: selected,
      }),
      null,
      ...this.#openItems(targets, empty),
      this.#item('Expand all levels', all((e) => new ExpandCommand(e.id, view, 99)), { disabled: empty }),
      ...this.#focusItems(targets),
      this.#item(
        several ? 'What depends on these' : 'What depends on this',
        () => this.bus.execute(FocusCommand.add(targets.map((e) => new FocusRule(where(e), FocusRule.EVERY, 'in', FocusRule.ALL)))),
        { title: 'Everything that uses it in any way, directly or through others: what a change to it could affect' },
      ),
      !several && reason === 'excluded'
        ? this.#item('Include', () => this.#include(entity))
        : this.#item('Exclude', all((e) => new AddRuleCommand(new ExcludeRule(where(e)))), {
            disabled: !several && reason !== null,
            why: 'It is already hidden, or something that contains it is excluded.',
          }),
    ];
    if (!several) {
      items.push(null, this.#submenu('Relations here', 'relations', () => this.#overrideItems('relations', this.#relationKinds(), entity)));
      if (graph.descendantsOf(entity).some((d) => d.access))
        items.push(this.#submenu('Members shown here', 'access', () => this.#overrideItems('access', ['public', 'protected', 'private'], entity)));
      items.push(null);
      if (this.#inside !== null && graph.kindClass(entity) === 'type')
        items.push(
          this.#item('Inside view…', () => this.#inside.open(entity), {
            disabled: !this.#inside.available(entity),
            why: 'It has no methods or fields to show.',
          }),
        );
      if (this.#code !== null && graph.kindClass(entity) === 'callable')
        items.push(
          this.#item('View code / flowchart…', () => this.#code.open(entity), {
            disabled: !this.#code.available(entity),
            why: 'The graph has no body for it: it is declared here but defined elsewhere, or not at all.',
          }),
        );
      items.push(
        this.#item('Show documentation', () => this.#docs.open(entity), {
          disabled: !entity.doc?.href || !this.#docs.available,
          why: 'This entity has no documentation link. Build the explorer with --tagfile and --docs.',
        }),
        this.#item('Copy qualified name', () => navigator.clipboard?.writeText(entity.qname)),
      );
    }
    return items;
  }

  /**
   * The items that open and close the entities. A single entity that can show
   * only the namespaces inside it gets its three states to choose from, with
   * the current one marked; otherwise there is Expand and Collapse.
   *
   * @param {Entity[]} targets The entities.
   * @param {boolean} empty Whether none of them has anything inside.
   * @return {MenuItem[]} The items.
   */
  #openItems(targets, empty) {
    const view = this.#views.view;
    const graph = this.store.graph;
    const all = (state) => () => targets.forEach((e) => this.bus.execute(new OpenCommand(e.id, view, state)));
    const states = targets.length === 1 ? Openness.states(targets[0], view, graph) : [];
    if (!states.includes('scopes'))
      return [
        this.#item('Expand', all('all'), { disabled: empty }),
        this.#item('Collapse', all('none'), { disabled: empty }),
      ];
    const node = view.node(targets[0].id);
    const now = node === null ? null : Openness.of(node);
    return [
      ['none', 'Closed'],
      ['scopes', 'Namespaces only'],
      ['all', 'Everything'],
    ].map(([state, label]) => this.#item(label, all(state), { checked: now === state, radio: true }));
  }

  /**
   * The items that focus on the entities. Without a focus there is one, to
   * focus on them. With one, an entity pulled in can be added to the focus,
   * a focused one taken out of it or looked at deeper or shallower, and
   * either can become the only thing in focus.
   *
   * @param {Entity[]} targets The entities.
   * @return {MenuItem[]} The items.
   */
  #focusItems(targets) {
    const view = this.#views.view;
    const rules = () => targets.map((e) => this.#focus.rule(new Matcher({ qname: e.qname })));
    const several = targets.length > 1;
    if (!view.focused)
      return [
        this.#item(several ? 'Focus on these' : 'Focus on this', () => this.bus.execute(FocusCommand.add(rules())), {
          title: 'Show only these and what is around them; the focus bar sets how far',
        }),
      ];
    const graph = this.store.graph;
    const focal = targets.every((e) => view.reach.isFocal(e.id));
    const only = this.#item(several ? 'Focus on these only' : 'Focus on this only', () => this.bus.execute(FocusCommand.only(rules())));
    if (!focal)
      return [
        this.#item('Add to focus', () => this.bus.execute(FocusCommand.add(rules())), {
          title: 'Show what is around it too',
        }),
        only,
      ];
    const selects = (rule) => targets.some((e) => rule.match.matches(e, graph));
    const left = FocusCommand.rules(this.store.recipe).filter(({ rule }) => !selects(rule));
    const depth = Math.max(...targets.map((e) => view.reach.depthOf(e.id)));
    const depths = [...Array.from({ length: 5 }, (_, i) => i + 1), FocusRule.ALL];
    return [
      this.#item(left.length === 0 ? 'Remove from focus (ends the focus)' : 'Remove from focus', () =>
        this.bus.execute(FocusCommand.remove(targets)),
      ),
      this.#submenu('Depth', 'focus-depth', () =>
        depths.map((hops) =>
          this.#item(hops >= FocusRule.ALL ? 'All the way' : `${hops} hop${hops === 1 ? '' : 's'}`, () => {
            this.#focus.hops = hops;
            this.bus.execute(FocusCommand.change((rule) => selects(rule), () => ({ hops })));
          }, { checked: depth === hops, radio: true, keepOpen: true }),
        ),
      ),
      left.length > 0 ? only : null,
    ].filter((item) => item !== null);
  }

  /**
   * The items of an override submenu for one entity: relation kinds or
   * access levels. Each shows whether the kind or level counts for the
   * entity now and, when clicked, flips that for this entity alone; the menu
   * stays open so several can be flipped.
   *
   * @param {string} what "relations" or "access".
   * @param {string[]} keys The relation kinds or access levels.
   * @param {Entity} entity The entity.
   * @return {Array<?MenuItem>} The items.
   */
  #overrideItems(what, keys, entity) {
    const graph = this.store.graph;
    const recipe = this.store.recipe;
    const rows = keys.map((key) => {
      const on = EntityOverrideCommand.effective(recipe, graph, entity, what, key);
      const label = what === 'relations' ? (graph.relationKinds[key]?.label ?? key) : key;
      return this.#item(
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
        { checked: on, keepOpen: true },
      );
    });
    return [
      ...rows,
      null,
      this.#item('Back to inherited', () => this.#clear(what, entity), {
        disabled: EntityOverrideCommand.find(recipe, what, entity.qname) < 0,
        why: 'Nothing is overridden for this entity.',
        keepOpen: true,
      }),
    ];
  }

  /**
   * Make an item that does something.
   *
   * @param {string} label The text.
   * @param {function(): void} action What it does.
   * @param {object} [options] disabled, why (shown when disabled), title
   * (shown on hover otherwise), checked, radio and keepOpen.
   * @return {MenuItem} The item.
   */
  #item(label, action, options = {}) {
    return {
      label,
      action,
      disabled: false,
      why: '',
      checked: null,
      radio: false,
      keepOpen: false,
      key: null,
      submenu: null,
      ...options,
    };
  }

  /**
   * Make an item that opens a submenu.
   *
   * @param {string} label The text.
   * @param {string} key Identifies the submenu, so it can be reopened after
   * a redraw.
   * @param {function(): Array<?MenuItem>} items Builds the submenu's items.
   * @return {MenuItem} The item.
   */
  #submenu(label, key, items) {
    return { ...this.#item(label, null), key, submenu: items };
  }

  /**
   * Make a heading: a line of text that cannot be clicked.
   *
   * @param {string} label The text.
   * @return {MenuItem} The item.
   */
  static #heading(label) {
    return { label, action: null, disabled: true, why: '', checked: null, radio: false, keepOpen: false, key: null, submenu: null, heading: true };
  }

  /**
   * Draw items into a panel.
   *
   * @param {HTMLElement} panel The menu or a submenu.
   * @param {Array<?MenuItem>} items The items.
   * @param {number} level 0 for the menu, 1 for its submenus, and so on.
   */
  #fill(panel, items, level) {
    let lastWasRule = true;
    for (const item of items) {
      if (item === null) {
        if (!lastWasRule) panel.append(Dom.el('hr'));
        lastWasRule = true;
        continue;
      }
      lastWasRule = false;
      panel.append(item.heading ? Dom.el('div', { class: 'menu-heading', text: item.label }) : this.#button(item, level));
    }
  }

  /**
   * Draw one item.
   *
   * @param {MenuItem} item The item.
   * @param {number} level The level of the panel it is in.
   * @return {HTMLButtonElement} The button.
   */
  #button(item, level) {
    const checkable = item.checked !== null;
    const mark = checkable ? (item.checked ? (item.radio ? '●' : '✓') : ' ') : null;
    const button = Dom.el(
      'button',
      {
        class: item.submenu ? 'has-submenu' : '',
        disabled: item.disabled,
        attrs: {
          role: checkable ? (item.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem',
          ...(checkable ? { 'aria-checked': String(item.checked) } : {}),
          ...(item.submenu ? { 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-key': item.key } : {}),
          ...(item.disabled && item.why ? { title: item.why } : item.title ? { title: item.title } : {}),
        },
        on: {
          click: (e) => {
            e.stopPropagation();
            if (item.submenu) {
              this.#cancelTimer();
              this.#openSubmenu(e.currentTarget, level);
              return;
            }
            if (!item.keepOpen) this.close();
            item.action();
          },
          mouseenter: (e) => this.#hover(e.currentTarget, item, level),
          keydown: (e) => {
            if (e.key === 'ArrowRight' && item.submenu) {
              e.preventDefault();
              this.#openSubmenu(e.currentTarget, level);
              this.#panels[level + 1]?.querySelector('button:not(:disabled)')?.focus();
            }
          },
        },
      },
      checkable ? `${mark} ${item.label}` : item.label,
    );
    if (item.submenu) button.append(Dom.el('span', { class: 'submenu-arrow', text: '▸', attrs: { 'aria-hidden': 'true' } }));
    button.submenu = item.submenu;
    return button;
  }

  /**
   * The pointer rests on an item: after a moment, open its submenu, or close
   * a submenu opened from another item of the same panel.
   *
   * @param {HTMLButtonElement} button The item.
   * @param {MenuItem} item Its description.
   * @param {number} level The level of its panel.
   */
  #hover(button, item, level) {
    this.#cancelTimer();
    const openHere = this.#path[level] === item.key && item.submenu;
    if (openHere) return;
    if (!item.submenu && this.#path.length <= level) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      if (item.submenu) this.#openSubmenu(button, level);
      else this.#closeFrom(level + 1);
    }, ContextMenu.HOVER_MS);
  }

  /**
   * Open the submenu of an item, closing any deeper ones.
   *
   * @param {HTMLButtonElement} button The item.
   * @param {number} level The level of its panel.
   */
  #openSubmenu(button, level) {
    this.#closeFrom(level + 1);
    const panel = this.#panel(button.submenu(), level + 1);
    button.setAttribute('aria-expanded', 'true');
    button.classList.add('open');
    this.#path.push(button.dataset.key);
    const at = button.getBoundingClientRect();
    const size = panel.getBoundingClientRect();
    let left = at.right - 2;
    if (at.right + size.width > window.innerWidth - 8) left = at.left - size.width + 2;
    ContextMenu.#placeAt(panel, left, at.top - 5, size);
  }

  /**
   * Close the submenus from a level down.
   *
   * @param {number} level The first level to close; 1 closes every submenu.
   */
  #closeFrom(level) {
    while (this.#panels.length > Math.max(level, 1)) {
      this.#panels.pop().remove();
      this.#path.pop();
    }
    const parent = this.#panels[level - 1];
    parent?.querySelectorAll(':scope > button.open').forEach((b) => {
      b.classList.remove('open');
      b.setAttribute('aria-expanded', 'false');
    });
  }

  /**
   * Stop a submenu that was about to open or close.
   */
  #cancelTimer() {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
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
}
