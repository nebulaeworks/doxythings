import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { ConnectionFinder } from '../derive/ConnectionFinder.js';
import { Matcher } from '../recipe/Matcher.js';
import { CollapseRule } from '../recipe/CollapseRule.js';
import { ExcludeRule } from '../recipe/ExcludeRule.js';
import { FocusRule } from '../recipe/FocusRule.js';
import { AddRuleCommand } from '../state/AddRuleCommand.js';
import { EntityOverrideCommand } from '../state/EntityOverrideCommand.js';
import { ExpandCommand } from '../state/ExpandCommand.js';
import { RevealCommand } from '../state/RevealCommand.js';
import { SelectCommand } from '../state/SelectCommand.js';

/**
 * Shows the selected entity and the controls that act on it: expand,
 * collapse, focus on its neighbourhood, exclude, open its documentation, and
 * what it uses and is used by.
 */
export class EntityPanel extends Component {
  /** Finds what connects selected boxes. @type {ConnectionFinder} */
  #finder = new ConnectionFinder();

  /** The most relations listed for one line. @type {number} */
  static MAX_RELATIONS = 40;

  /** The most pairs of selected boxes described. @type {number} */
  static MAX_PAIRS = 10;

  /** The most chains listed for one pair. @type {number} */
  static MAX_PATHS = 6;

  /** Provides the current view. @type {ViewService} */
  #views;

  /** Shows documentation. @type {DocModal} */
  #docs;

  /** The focus controls the user last set. @type {{direction: string, hops: number, relations: string}} */
  #focus = { direction: 'both', hops: 1, relations: '' };

  /**
   * Create the panel.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {ViewService} views The current view.
   * @param {DocModal} docs Shows documentation.
   */
  constructor(root, store, bus, views, docs) {
    super(root, store, bus);
    this.#views = views;
    this.#docs = docs;
  }

  /**
   * Draw the panel from the current selection.
   */
  render() {
    Dom.clear(this.root);
    const ids = this.store.selection.ids;
    if (ids.length === 0) return this.#none();
    if (ids.length > 1) {
      const graph = this.store.graph;
      const entities = ids.filter((id) => graph.entity(id) !== null);
      Dom.append(
        this.root,
        Dom.el('p', { text: `${ids.length} selected:` }),
        Dom.el(
          'ul',
          { class: 'links' },
          ...ids.map((id) => Dom.el('li', { text: graph.entity(id)?.qname ?? id })),
        ),
        entities.length > 0 ? this.#actions(entities) : null,
        entities.length > 1 ? this.#connections(entities) : null,
      );
      return;
    }
    const graph = this.store.graph;
    const edge = this.#views.view.edge(ids[0]);
    if (edge !== null) return Dom.append(this.root, this.#edge(edge));
    const entity = graph.entity(ids[0]);
    if (!entity) return this.#none();
    Dom.append(
      this.root,
      Dom.el('h3', { text: entity.name }),
      Dom.el('p', { class: 'muted', text: `${graph.kindLabel(entity)} · ${entity.qname}` }),
      entity.signature ? Dom.el('p', { class: 'signature', text: entity.signature }) : null,
      entity.doc?.brief ? Dom.el('p', { text: entity.doc.brief }) : null,
      entity.loc
        ? Dom.el('p', { class: 'muted', text: `${entity.loc.file}:${entity.loc.line}` })
        : null,
      this.#attributes(entity),
      this.#actions([entity.id]),
      this.#overrides(entity),
      this.#relations(entity),
    );
  }

  /**
   * Describe what connects the selected boxes: for each pair, the lines
   * between them, or the shortest chains through other boxes.
   *
   * @param {string[]} ids The selected entity ids.
   * @return {HTMLElement} The description.
   */
  #connections(ids) {
    const found = this.#finder.find(this.#views.view, ids);
    const says = {
      direct: 'joined directly',
      indirect: 'joined through other boxes',
      shared: 'both connect to the same boxes, though not one to the other',
      none: `not connected within ${ConnectionFinder.MAX_HOPS} lines`,
    };
    const label = (kind) => this.store.graph.relationKinds[kind]?.label ?? kind;
    const hop = (h) => `${h.from.entity.name} → ${h.to.entity.name} (${h.kinds.map(label).join(', ')})`;
    return Dom.el(
      'div',
      { class: 'connections' },
      Dom.el('h4', { text: 'Connections' }),
      ...found.links.slice(0, EntityPanel.MAX_PAIRS).map((l) =>
        Dom.el(
          'div',
          { class: 'relation' },
          Dom.el('p', {}, Dom.el('strong', { text: `${l.from.entity.name} and ${l.to.entity.name}` }), ` ${says[l.kind]}`),
          ...l.paths
            .slice(0, EntityPanel.MAX_PATHS)
            .map((path) => Dom.el('p', { class: 'muted', text: path.map(hop).join(' ; ') })),
          l.paths.length > EntityPanel.MAX_PATHS
            ? Dom.el('p', { class: 'muted', text: `… and ${l.paths.length - EntityPanel.MAX_PATHS} more` })
            : null,
        ),
      ),
      found.links.length > EntityPanel.MAX_PAIRS
        ? Dom.el('p', { class: 'muted', text: `… and ${found.links.length - EntityPanel.MAX_PAIRS} more pairs` })
        : null,
      found.truncated
        ? Dom.el('p', { class: 'muted', text: 'Some chains are left out to keep the picture readable.' })
        : null,
    );
  }

  /**
   * Say that nothing is selected.
   */
  #none() {
    Dom.append(
      this.root,
      Dom.el('p', {
        class: 'muted',
        text: 'Select a box or a line to see what it is and what you can do with it.',
      }),
    );
  }

  /**
   * Describe an edge: what it connects and why it is drawn.
   *
   * @param {ViewEdge} edge The edge.
   * @return {HTMLElement} The description.
   */
  #edge(edge) {
    const graph = this.store.graph;
    const link = (entity) =>
      Dom.el('a', {
        href: '#',
        text: entity.qname,
        on: {
          click: (e) => {
            e.preventDefault();
            this.#go(entity.id);
          },
        },
      });
    const label = (kind) => graph.relationKinds[kind]?.label ?? kind;
    const summary = `${label(edge.kind)} ×${edge.weight}`;
    const lifted = edge.relations.some((r) => r.from !== edge.from.id || r.to !== edge.to.id);
    const shown = edge.relations.slice(0, EntityPanel.MAX_RELATIONS);
    return Dom.el(
      'div',
      { class: 'edge-info' },
      Dom.el('h3', { text: summary }),
      Dom.el('p', {}, link(edge.from.entity), ' → ', link(edge.to.entity)),
      Dom.el('p', {
        class: 'muted',
        text: `${edge.relations.length} relation${edge.relations.length === 1 ? '' : 's'}, certainty ${edge.certainty}${
          lifted ? '. Open a box to see the lines between what is inside.' : ''
        }`,
      }),
      ...shown.map((r) => {
        const detail = Object.entries(r.detail).map(([k, v]) => `${k}: ${v}`);
        return Dom.el(
          'div',
          { class: 'relation' },
          Dom.el('p', {}, link(graph.entity(r.from)), ' → ', link(graph.entity(r.to))),
          Dom.el('p', {
            class: 'muted',
            text: [
              label(r.kind),
              r.certainty,
              r.weight > 1 ? `${r.weight} places` : '1 place',
              ...detail,
            ].join(' · '),
          }),
          r.sites.length
            ? Dom.el('p', {
                class: 'muted',
                text: r.sites.map((s) => `${s.file}:${s.line}`).join(', '),
              })
            : null,
        );
      }),
      edge.relations.length > shown.length
        ? Dom.el('p', {
            class: 'muted',
            text: `… and ${edge.relations.length - shown.length} more`,
          })
        : null,
    );
  }

  /**
   * List an entity's access, linkage and attributes.
   *
   * @param {Entity} entity The entity.
   * @return {?HTMLElement} The line, or null when there is nothing to say.
   */
  #attributes(entity) {
    const parts = [
      entity.access,
      entity.linkage === 'internal' ? 'internal linkage' : null,
      ...Object.keys(entity.attrs).filter((k) => entity.attrs[k]),
      ...entity.tags,
    ].filter(Boolean);
    return parts.length
      ? Dom.el(
          'p',
          { class: 'chips' },
          ...parts.map((p) => Dom.el('span', { class: 'chip', text: p })),
        )
      : null;
  }

  /**
   * Build the controls that act on the given entities.
   *
   * @param {string[]} ids The entity ids.
   * @return {HTMLElement} The controls.
   */
  #actions(ids) {
    const graph = this.store.graph;
    const where = (id) => new Matcher({ qname: graph.entity(id).qname });
    const each = (make) => () =>
      ids.forEach((id) => this.bus.execute(new AddRuleCommand(make(where(id)))));
    const kinds = [...new Set(graph.relations.map((r) => r.kind))].sort();
    const sel = (options, current, onChange) =>
      Dom.el(
        'select',
        { on: { change: (e) => onChange(e.target.value) } },
        ...options.map(([v, label]) =>
          Dom.el('option', { value: v, text: label, selected: v === String(current) }),
        ),
      );
    const focus = () =>
      each(
        (m) =>
          new FocusRule(
            m,
            this.#focus.relations ? [this.#focus.relations] : null,
            this.#focus.direction,
            this.#focus.hops,
          ),
      )();
    const only = ids.length === 1 ? graph.entity(ids[0]) : null;
    return Dom.el(
      'div',
      { class: 'actions' },
      Dom.el(
        'div',
        { class: 'row-actions' },
        Dom.el('button', {
          text: 'Expand',
          on: {
            click: () =>
              ids.forEach((id) => this.bus.execute(new ExpandCommand(id, this.#views.view, 1))),
          },
        }),
        Dom.el('button', {
          text: 'Expand all',
          on: {
            click: () =>
              ids.forEach((id) => this.bus.execute(new ExpandCommand(id, this.#views.view, 99))),
          },
        }),
        Dom.el('button', { text: 'Collapse', on: { click: each((m) => new CollapseRule(m)) } }),
        Dom.el('button', { text: 'Exclude', on: { click: each((m) => new ExcludeRule(m)) } }),
        only?.doc?.href && this.#docs.available
          ? Dom.el('button', { text: 'Documentation', on: { click: () => this.#docs.open(only) } })
          : null,
      ),
      Dom.el(
        'fieldset',
        {},
        Dom.el('legend', { text: 'Focus on neighbourhood' }),
        Dom.el(
          'div',
          { class: 'row-actions' },
          sel(
            [['', 'enabled relations'], ...kinds.map((k) => [k, k])],
            this.#focus.relations,
            (v) => {
              this.#focus.relations = v;
            },
          ),
          sel(
            [
              ['both', 'both ways'],
              ['out', 'outgoing'],
              ['in', 'incoming'],
            ],
            this.#focus.direction,
            (v) => {
              this.#focus.direction = v;
            },
          ),
          sel(
            [1, 2, 3, 4].map((n) => [String(n), `${n} hop${n > 1 ? 's' : ''}`]),
            this.#focus.hops,
            (v) => {
              this.#focus.hops = Number(v);
            },
          ),
          Dom.el('button', { text: 'Focus', on: { click: focus } }),
        ),
      ),
    );
  }

  /**
   * Build the controls that override, for this entity alone, which relation
   * kinds and which member access levels follow the global settings.
   *
   * @param {Entity} entity The entity.
   * @return {HTMLElement} The controls.
   */
  #overrides(entity) {
    const graph = this.store.graph;
    const recipe = this.store.recipe;
    const stateOf = (what, key) => {
      const at = EntityOverrideCommand.find(recipe, what, entity.qname);
      const rule = at >= 0 ? recipe.rules[at] : null;
      if (rule?.show.includes(key)) return 'show';
      if (rule?.hide.includes(key)) return 'hide';
      return 'inherit';
    };
    const row = (what, key, label) =>
      Dom.el(
        'label',
        { class: 'override-row' },
        Dom.el('span', { text: label }),
        Dom.el(
          'select',
          {
            attrs: { 'aria-label': `${label} for ${entity.name}` },
            on: {
              change: (e) =>
                this.bus.execute(new EntityOverrideCommand(what, entity.qname, key, e.target.value)),
            },
          },
          ...[
            [
              'inherit',
              `Inherit (${
                EntityOverrideCommand.effective(recipe, graph, entity, what, key, false)
                  ? 'shown'
                  : 'hidden'
              })`,
            ],
            ['show', 'Show'],
            ['hide', 'Hide'],
          ].map(([value, text]) =>
            Dom.el('option', { value, text, selected: value === stateOf(what, key) }),
          ),
        ),
      );
    const kinds = [...new Set(graph.relations.map((r) => r.kind))].sort();
    const hasMembers = graph.descendantsOf(entity).some((d) => d.access);
    return Dom.el(
      'div',
      { class: 'overrides' },
      Dom.el(
        'fieldset',
        {},
        Dom.el('legend', { text: 'Relations for this entity' }),
        Dom.el('p', {
          class: 'muted',
          text: 'Applies to relations to or from it, or anything inside it.',
        }),
        ...kinds.map((k) => row('relations', k, graph.relationKinds[k]?.label ?? k)),
      ),
      hasMembers
        ? Dom.el(
            'fieldset',
            {},
            Dom.el('legend', { text: 'Members shown' }),
            Dom.el('p', { class: 'muted', text: 'Applies to the members inside it.' }),
            ...['public', 'protected', 'private'].map((level) => row('access', level, level)),
          )
        : null,
    );
  }

  /**
   * List what an entity, and everything inside it, uses and is used by.
   *
   * @param {Entity} entity The entity.
   * @return {HTMLElement} The lists.
   */
  #relations(entity) {
    const graph = this.store.graph;
    const inside = new Set([entity, ...graph.descendantsOf(entity)]);
    const group = (relations, endOf) => {
      const totals = new Map();
      for (const r of relations) {
        const other = graph.entity(endOf(r));
        if (inside.has(other)) continue;
        const t = totals.get(other.id) ?? { entity: other, weight: 0, kinds: new Set() };
        t.weight += r.weight;
        t.kinds.add(r.kind);
        totals.set(other.id, t);
      }
      return [...totals.values()].sort((a, b) => b.weight - a.weight);
    };
    const out = [];
    const mine = [...inside];
    const uses = group(
      mine.flatMap((e) => graph.outgoing(e)),
      (r) => r.to,
    );
    const usedBy = group(
      mine.flatMap((e) => graph.incoming(e)),
      (r) => r.from,
    );
    const list = (title, items) =>
      items.length === 0
        ? null
        : Dom.el(
            'div',
            {},
            Dom.el('h4', { text: `${title} (${items.length})` }),
            Dom.el(
              'ul',
              { class: 'links' },
              ...items.slice(0, 40).map((t) =>
                Dom.el(
                  'li',
                  {},
                  Dom.el('a', {
                    href: '#',
                    text: t.entity.qname,
                    on: {
                      click: (e) => {
                        e.preventDefault();
                        this.#go(t.entity.id);
                      },
                    },
                  }),
                  Dom.el('span', {
                    class: 'muted',
                    text: ` ${[...t.kinds].join(', ')} ×${t.weight}`,
                  }),
                ),
              ),
            ),
            items.length > 40
              ? Dom.el('p', { class: 'muted', text: `… and ${items.length - 40} more` })
              : null,
          );
    out.push(list('Uses', uses), list('Used by', usedBy));
    return Dom.el('div', { class: 'relations' }, ...out);
  }

  /**
   * Make an entity visible and select it.
   *
   * @param {string} id The entity's id.
   */
  #go(id) {
    this.bus.execute(new RevealCommand(id, this.#views.view));
    this.bus.execute(new SelectCommand(id));
  }
}
