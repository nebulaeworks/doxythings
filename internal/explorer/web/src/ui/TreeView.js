import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { ExcludeRule } from '../recipe/ExcludeRule.js';
import { Matcher } from '../recipe/Matcher.js';
import { RelationsRule } from '../recipe/RelationsRule.js';
import { AccessRule } from '../recipe/AccessRule.js';
import { AddRuleCommand } from '../state/AddRuleCommand.js';
import { ReplaceRecipeCommand } from '../state/ReplaceRecipeCommand.js';
import { RevealCommand } from '../state/RevealCommand.js';
import { SelectCommand } from '../state/SelectCommand.js';

/**
 * The entities as a tree: namespaces holding their namespaces, classes and
 * functions, classes holding their members. Rows are drawn only for the parts
 * the user has opened, so a large codebase stays fast. Clicking a row selects
 * the entity, the arrow opens it, and right-clicking opens the entity's menu.
 */
export class TreeView extends Component {
  /** How long a row's children take to slide in or out, at least, in milliseconds. @type {number} */
  static SLIDE_MS = 160;

  /** The ids of the opened entities. @type {Set<string>} */
  #open = new Set();

  /** The override rules by kind and entity, rebuilt on every draw. @type {Map<string, Rule>} */
  #overrides = new Map();

  /** The current view, to show what is hidden or excluded. @type {ViewService} */
  #views;

  /** Opens the context menu. @type {ContextMenu} */
  #menu;

  /**
   * Create the tree.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {ViewService} views The current view.
   * @param {ContextMenu} menu The context menu.
   */
  constructor(root, store, bus, views, menu) {
    super(root, store, bus);
    this.#views = views;
    this.#menu = menu;
    for (const e of store.graph.roots) this.#open.add(e.id);
    root.addEventListener('keydown', (event) => this.#keyDown(event));
    views.subscribe(() => this.render());
  }

  /**
   * Find the entities that have relation or access overrides.
   *
   * @return {Map<string, Rule>} The override rules, keyed by "relations:" or
   * "access:" and the entity's qualified name.
   */
  #collectOverrides() {
    const found = new Map();
    for (const rule of this.store.recipe.rules) {
      const qname = rule.match.toJSON().qname;
      if (qname === undefined) continue;
      if (rule instanceof RelationsRule) found.set(`relations:${qname}`, rule);
      else if (rule instanceof AccessRule) found.set(`access:${qname}`, rule);
    }
    return found;
  }

  /**
   * Draw the tree. When the selection changed to something that is not
   * showing, open the way to it.
   *
   * @param {{recipe: boolean, selection: boolean}} change What changed.
   */
  update(change) {
    if (change.selection) this.#openToSelection();
    if (!change.recipe) this.render();
  }

  /**
   * Draw the tree from the current state.
   */
  render() {
    this.#overrides = this.#collectOverrides();
    Dom.clear(this.root);
    const list = Dom.el('ul', { class: 'tree', attrs: { role: 'tree' } });
    for (const e of this.store.graph.roots) list.append(this.#row(e));
    this.root.append(list);
  }

  /**
   * Open the tree down to the selected entity.
   */
  #openToSelection() {
    const graph = this.store.graph;
    for (const id of this.store.selection.ids) {
      const entity = graph.entity(id);
      if (entity !== null) for (const a of graph.ancestorsOf(entity)) this.#open.add(a.id);
    }
  }

  /**
   * Build the item for an entity and, when it is open, its children.
   *
   * @param {Entity} entity The entity.
   * @return {HTMLElement} The list item.
   */
  #row(entity) {
    const graph = this.store.graph;
    const children = graph.childrenOf(entity);
    const open = this.#open.has(entity.id);
    const view = this.#views.view;
    const selected = this.store.selection.has(entity.id);
    const state = view.node(entity.id) !== null ? '' : ' hidden-entity';
    const arrow = children.length
      ? Dom.el('button', {
          class: 'arrow',
          text: open ? '▾' : '▸',
          attrs: { 'aria-label': open ? 'Collapse' : 'Expand', tabindex: '-1' },
          on: {
            click: (e) => {
              e.stopPropagation();
              this.#toggle(entity.id);
            },
          },
        })
      : Dom.el('span', { class: 'arrow spacer' });
    const row = Dom.el(
      'div',
      {
        class: `row${selected ? ' selected' : ''}${state}`,
        data: { id: entity.id },
        attrs: { tabindex: '0', title: entity.qname },
        on: {
          click: (e) =>
            this.bus.execute(
              new SelectCommand(entity.id, e.ctrlKey || e.metaKey ? 'toggle' : 'replace'),
            ),
          contextmenu: (e) => {
            e.preventDefault();
            this.#menu.open(entity.id, e.clientX, e.clientY);
          },
        },
      },
      arrow,
      Dom.el('span', {
        class: `kind kind-${graph.kindClass(entity)}`,
        text: graph.kindLabel(entity).charAt(0),
        attrs: { title: graph.kindLabel(entity) },
      }),
      Dom.el('span', { class: 'name', text: entity.name }),
      this.#markers(entity),
    );
    const item = Dom.el(
      'li',
      {
        attrs: {
          role: 'treeitem',
          'aria-selected': String(selected),
          ...(children.length ? { 'aria-expanded': String(open) } : {}),
        },
      },
      row,
    );
    if (open && children.length) {
      const sub = Dom.el('ul', { attrs: { role: 'group' } });
      for (const c of children) sub.append(this.#row(c));
      item.append(sub);
    }
    return item;
  }

  /**
   * The icons at the end of a row: the entity's overrides, then its eye.
   *
   * @param {Entity} entity The entity.
   * @return {HTMLElement} The icons.
   */
  #markers(entity) {
    const graph = this.store.graph;
    const override = (what, icon, label) => {
      const rule = this.#overrides.get(`${what}:${entity.qname}`);
      if (!rule) return null;
      const parts = [
        ...rule.show.map((k) => `show ${graph.relationKinds[k]?.label ?? k}`),
        ...rule.hide.map((k) => `hide ${graph.relationKinds[k]?.label ?? k}`),
      ];
      const text = `${label} overridden here: ${parts.join(', ')}`;
      return Dom.el(
        'button',
        {
          class: 'icon-button override',
          attrs: {
            tabindex: '-1',
            'aria-label': text,
            title: `${text}. Click to change it.`,
          },
          on: {
            click: (e) => {
              e.stopPropagation();
              const at = e.currentTarget.getBoundingClientRect();
              this.#menu.open(entity.id, at.right, at.top, what);
            },
          },
        },
        Dom.icon(icon),
      );
    };
    return Dom.el(
      'span',
      { class: 'row-icons' },
      override('relations', 'link', 'Relations'),
      override('access', 'lock', 'Member visibility'),
      this.#eye(entity),
    );
  }

  /**
   * The eye at the end of a row, which says whether the entity is drawn and
   * hides or shows it. An entity excluded by a rule shows a crossed eye that
   * includes it again; one hidden for another reason shows a faint crossed
   * eye that says why; one that is merely inside a collapsed box shows a
   * faint eye that brings it into view.
   *
   * @param {Entity} entity The entity.
   * @return {HTMLElement} The button.
   */
  #eye(entity) {
    const view = this.#views.view;
    const reason = view.hiddenReason(entity);
    const drawn = view.node(entity.id) !== null;
    let icon = 'eye';
    let title;
    let act = null;
    let faint = false;
    if (reason === 'excluded') {
      icon = 'eye-off';
      title = 'Excluded. Click to include it again.';
      act = () => this.#include(entity);
    } else if (reason !== null) {
      icon = 'eye-off';
      faint = true;
      title = {
        inherited: 'Hidden because something that contains it is excluded.',
        generated:
          'Hidden because a macro generated it. Switch on "Show generated entities" to see it.',
        access: `Hidden by its access level (${entity.access}). Change which members are shown to see it.`,
      }[reason];
    } else if (drawn) {
      title = 'Shown. Click to exclude it.';
      act = () =>
        this.bus.execute(new AddRuleCommand(new ExcludeRule(new Matcher({ qname: entity.qname }))));
    } else {
      faint = true;
      title = 'Not drawn yet: it is inside a box that is not open. Click to show it.';
      act = () => this.bus.execute(new RevealCommand(entity.id, view));
    }
    return Dom.el(
      'button',
      {
        class: `icon-button eye${faint ? ' faint' : ''}`,
        disabled: act === null,
        attrs: { tabindex: '-1', 'aria-label': title, title },
        on: {
          click: (e) => {
            e.stopPropagation();
            if (act !== null) act();
          },
        },
      },
      Dom.icon(icon),
    );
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
   * Open or close an entity.
   *
   * @param {string} id The entity's id.
   */
  #toggle(id) {
    this.#setOpen(id, !this.#open.has(id));
  }

  /**
   * Open or close an entity's row, sliding its children in or out.
   *
   * @param {string} id The entity's id.
   * @param {boolean} open Whether to open it.
   */
  #setOpen(id, open) {
    if (open === this.#open.has(id)) return;
    const group = () =>
      this.root.querySelector(`[data-id="${CSS.escape(id)}"]`)?.parentElement.querySelector(':scope > ul');
    const motion = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (open) {
      this.#open.add(id);
      this.render();
      const sub = group();
      if (motion && sub) TreeView.#slide(sub, 0, sub.scrollHeight);
      return;
    }
    this.#open.delete(id);
    const sub = group();
    const arrow = this.root.querySelector(`[data-id="${CSS.escape(id)}"] .arrow`);
    if (arrow) {
      arrow.textContent = '▸';
      arrow.setAttribute('aria-label', 'Expand');
      arrow.closest('li')?.setAttribute('aria-expanded', 'false');
    }
    if (!motion || !sub) {
      this.render();
      return;
    }
    TreeView.#slide(sub, sub.scrollHeight, 0).finished.then(
      () => {
        if (!this.#open.has(id)) this.render();
      },
      () => {},
    );
  }

  /**
   * Animate a list's height, hiding what does not fit while it moves.
   *
   * @param {HTMLElement} element The list.
   * @param {number} from The height to start at, in pixels.
   * @param {number} to The height to end at, in pixels.
   * @return {Animation} The animation.
   */
  static #slide(element, from, to) {
    element.style.overflow = 'hidden';
    const animation = element.animate(
      [
        { height: `${from}px`, opacity: from ? 1 : 0 },
        { height: `${to}px`, opacity: to ? 1 : 0 },
      ],
      { duration: TreeView.SLIDE_MS + Math.min(150, Math.max(from, to) / 8), easing: 'ease-out', fill: to ? 'none' : 'forwards' },
    );
    animation.finished.then(
      () => {
        if (to) element.style.removeProperty('overflow');
      },
      () => {},
    );
    return animation;
  }

  /**
   * Move around the tree with the keyboard: up and down between rows, right
   * to open, left to close, enter to select.
   *
   * @param {KeyboardEvent} event The key event.
   */
  #keyDown(event) {
    const rows = [...this.root.querySelectorAll('.row')];
    const at = rows.indexOf(document.activeElement);
    const id = document.activeElement?.dataset?.id;
    const move = (i) => {
      event.preventDefault();
      rows[Math.max(0, Math.min(rows.length - 1, i))]?.focus();
    };
    if (event.key === 'ArrowDown') move(at + 1);
    else if (event.key === 'ArrowUp') move(at - 1);
    else if (event.key === 'ArrowRight' && id) {
      event.preventDefault();
      this.#setOpen(id, true);
      this.root.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus();
    } else if (event.key === 'ArrowLeft' && id) {
      event.preventDefault();
      this.#setOpen(id, false);
      this.root.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus();
    } else if (event.key === 'Enter' && id) this.bus.execute(new SelectCommand(id));
  }
}
