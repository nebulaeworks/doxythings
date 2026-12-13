import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { Measures } from '../derive/Measures.js';
import { DocText } from './DocText.js';
import { IconSwitch } from './IconSwitch.js';
import { RelationSwatch } from './RelationSwatch.js';
import { RelationStyle } from '../render/RelationStyle.js';
import { UmlText } from '../notation/UmlText.js';
import { ConnectionFinder } from '../derive/ConnectionFinder.js';
import { EntityOverrideCommand } from '../state/EntityOverrideCommand.js';
import { NavigateCommand } from '../state/NavigateCommand.js';

/**
 * Shows what is selected: an entity's details, what it uses and is used by,
 * and anything overridden for it; what connects several selected boxes; or
 * why a selected line is drawn. It is for reading: the actions are in the
 * right-click menu, and the panel only links to other entities and to the
 * documentation.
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

  /** The folding parts the user opened or closed, by key; they stay so while the panel redraws. @type {Map<string, boolean>} */
  #folds = new Map();

  /** How each list is grouped, "flat", "namespace" or "relation", by list: "uses" or "usedby". @type {Object<string, string>} */
  #grouping = { uses: 'flat', usedby: 'flat' };

  /** Whether Uses and Used by list every relation, not only what the filters draw. @type {boolean} */
  #showFiltered = true;

  /** Where the grouping is remembered, or null. @type {?Storage} */
  #storage;

  /** Where each list's grouping is remembered, followed by the list's name. @type {string} */
  static GROUPING_KEY = 'doxythings.grouping';

  /** The key the choice between every relation and only the filtered ones is stored under. @type {string} */
  static SCOPE_KEY = 'doxythings.relations-scope';

  /** The ways Uses and Used by can be grouped. @type {Array<{id: string, label: string, icon: string}>} */
  static GROUPINGS = [
    { id: 'flat', label: 'One list, most used first', icon: 'list' },
    { id: 'namespace', label: 'Group by namespace or class', icon: 'package' },
    { id: 'relation', label: 'Group by relation kind', icon: 'relation' },
  ];

  /** The entities whose full description is shown, by id. @type {Set<string>} */
  #expanded = new Set();

  /** Notes that always show, even with the description folded. @type {Set<string>} */
  static URGENT = new Set(['warning', 'attention', 'deprecated', 'bug']);

  /** Shows documentation. @type {DocModal} */
  #docs;

  /** Shows a class's inside view, and the lines drawn there. @type {?InsideView} */
  #inside;

  /** Shows a function's code and flowchart. @type {?CodeView} */
  #code;

  /**
   * Create the panel.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {ViewService} views The current view.
   * @param {DocModal} docs Shows documentation.
   * @param {?Storage} [storage] Where to remember how lists are grouped.
   * @param {?InsideView} [inside] Shows a class's inside view and knows the
   * lines drawn there; null offers none.
   * @param {?CodeView} [code] Shows a function's code and flowchart; null
   * offers neither.
   */
  constructor(root, store, bus, views, docs, storage = null, inside = null, code = null) {
    super(root, store, bus);
    this.#views = views;
    this.#docs = docs;
    this.#inside = inside;
    this.#code = code;
    this.#storage = storage;
    try {
      this.#showFiltered = storage?.getItem(EntityPanel.SCOPE_KEY) !== 'filtered';
    } catch {
      // storage can be blocked; the lists show every relation
    }
    for (const list of Object.keys(this.#grouping)) {
      try {
        // A grouping saved before the lists had one each applies to both.
        const saved =
          storage?.getItem(`${EntityPanel.GROUPING_KEY}.${list}`) ?? storage?.getItem(EntityPanel.GROUPING_KEY);
        if (EntityPanel.GROUPINGS.some((g) => g.id === saved)) this.#grouping[list] = saved;
      } catch {
        // storage can be blocked; the flat list stands
      }
    }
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
      // Connections are between boxes, so selected entities that are not drawn are left out.
      const shown = entities.filter((id) => this.#views.view.node(id) !== null);
      Dom.append(
        this.root,
        Dom.el('p', { text: `${ids.length} selected:` }),
        Dom.el(
          'ul',
          { class: 'links' },
          ...ids.map((id) => {
            const e = graph.entity(id);
            return Dom.el('li', {}, e ? this.#link(e) : id);
          }),
        ),
        shown.length > 1 ? this.#connections(shown) : null,
        EntityPanel.#hint(`Right-click any of them to act on all ${entities.length}.`),
      );
      return;
    }
    const graph = this.store.graph;
    const edge = this.#inside?.edge(ids[0]) ?? this.#views.view.edge(ids[0]);
    if (edge !== null) return Dom.append(this.root, this.#edge(edge));
    const entity = graph.entity(ids[0]);
    if (!entity) return this.#none();
    const doc = entity.doc ?? {};
    Dom.append(
      this.root,
      Dom.el('h3', { class: 'entity-title' }, Dom.el('span', { text: entity.name }), ...this.#badges(entity)),
      Dom.el('p', { class: 'muted', text: `${graph.kindLabel(entity)} · ${entity.qname}` }),
      ...this.#description(entity),
      this.#facts(entity),
      entity.loc
        ? Dom.el('p', { class: 'muted', text: `${entity.loc.file}:${entity.loc.line}` })
        : null,
      this.#measures(entity),
      this.#actions(entity),
      this.#overrides(entity),
      this.#relations(entity),
      EntityPanel.#hint('Right-click it, on the canvas or in the list, for what you can do with it.'),
    );
  }

  /**
   * What a function's body measures: its complexity, length and coverage.
   *
   * @param {Entity} entity The entity.
   * @return {?HTMLElement} The measures, or null for an entity without a body.
   */
  #measures(entity) {
    const body = Measures.describe(entity);
    if (body === '') return null;
    const coverage = Measures.describeCoverage(entity);
    const untested = entity.coverage !== null && Measures.covered(entity) === 0;
    return Dom.el(
      'p',
      { class: 'entity-measures' },
      Dom.el('span', { text: body }),
      coverage ? Dom.el('br') : null,
      coverage ? Dom.el('span', { class: untested ? 'warn' : '', text: coverage }) : null,
    );
  }

  /**
   * Links to more about an entity: its documentation, for a class its
   * inside view, and for a function its code.
   *
   * @param {Entity} entity The entity.
   * @return {?HTMLElement} The links, or null when there are none.
   */
  #actions(entity) {
    const link = (text, act, title = '') =>
      Dom.el('a', {
        href: '#',
        text,
        attrs: title ? { title } : {},
        on: {
          click: (e) => {
            e.preventDefault();
            act();
          },
        },
      });
    const links = [];
    if (entity.doc?.href && this.#docs.available) links.push(link('Documentation', () => this.#docs.open(entity)));
    if (this.#inside?.available(entity))
      links.push(link('Inside view', () => this.#inside.open(entity), 'The calls, reads and writes between its members'));
    if (this.#code?.available(entity))
      links.push(link('Code', () => this.#code.open(entity), 'Its code, and its control flow as a flowchart'));
    if (links.length === 0) return null;
    return Dom.el('p', { class: 'entity-actions' }, ...links.flatMap((l, i) => (i === 0 ? [l] : [' · ', l])));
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
    return this.#fold('connections', 'Connections', found.links.length, [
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
    ]);
  }

  /**
   * Say that nothing is selected.
   */
  #none() {
    Dom.append(
      this.root,
      Dom.el('p', {
        class: 'muted',
        text: 'Select a box or a line to see what it is. Right-click a box for what you can do with it.',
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
   * The badges that go beside an entity's name: its access, linkage,
   * attributes such as static or const, and tags.
   *
   * @param {Entity} entity The entity.
   * @return {HTMLElement[]} The badges.
   */
  #badges(entity) {
    return [
      entity.access,
      entity.linkage === 'internal' ? 'internal linkage' : null,
      ...Object.keys(entity.attrs).filter((k) => entity.attrs[k]),
      ...entity.tags,
    ]
      .filter(Boolean)
      .map((p) => Dom.el('span', { class: 'chip', text: p }));
  }

  /**
   * An entity's description: the brief, then "…more" when there is more to
   * read, which shows the details, the notes and the implementation notes,
   * ending in "less". Warnings and the like always show.
   *
   * @param {Entity} entity The entity.
   * @return {HTMLElement[]} The elements, in order.
   */
  #description(entity) {
    const doc = entity.doc ?? {};
    const note = (n) =>
      Dom.el(
        'p',
        { class: `doc-note doc-${n.kind}` },
        Dom.el('strong', { text: `${EntityPanel.#noteLabel(n.kind)}: ` }),
        ...DocText.inline(n.text),
      );
    const notes = doc.notes ?? [];
    const urgent = notes.filter((n) => EntityPanel.URGENT.has(n.kind)).map(note);
    const rest = [
      ...(doc.details ? DocText.blocks(doc.details) : []),
      ...notes.filter((n) => !EntityPanel.URGENT.has(n.kind)).map(note),
      doc.internal
        ? Dom.el(
            'div',
            { class: 'doc-internal' },
            Dom.el('div', {
              class: 'doc-internal-title',
              text: 'Implementation notes',
              attrs: { title: 'From @internal, or from a comment on the implementation rather than the declaration' },
            }),
            ...DocText.blocks(doc.internal),
          )
        : null,
    ].filter(Boolean);
    if (!doc.brief) return [...rest, ...urgent];
    const open = this.#expanded.has(entity.id);
    const toggle = (text, label) =>
      Dom.el('button', {
        class: 'link-button',
        text,
        attrs: { 'aria-expanded': String(open), 'aria-label': label },
        on: {
          click: () => {
            if (open) this.#expanded.delete(entity.id);
            else this.#expanded.add(entity.id);
            this.render();
          },
        },
      });
    const brief = Dom.el(
      'p',
      { class: 'brief' },
      ...DocText.inline(doc.brief),
      rest.length && !open ? ' ' : null,
      rest.length && !open ? toggle('…more', 'Show the full description') : null,
      doc.internal && !open ? Dom.el('span', { class: 'chip impl-chip', text: 'has implementation notes' }) : null,
    );
    if (!open || rest.length === 0) return [brief, ...urgent];
    return [brief, ...rest, Dom.el('p', { class: 'less' }, toggle('less', 'Show only the brief')), ...urgent];
  }

  /**
   * The label of a documented section such as a note or a precondition.
   *
   * @param {string} kind The command that started it, such as "pre".
   * @return {string} The label.
   */
  static #noteLabel(kind) {
    const labels = { pre: 'Requires', post: 'Ensures', see: 'See also', sa: 'See also', invariant: 'Invariant' };
    return labels[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1);
  }

  /**
   * The facts the box on the canvas has no room for: where the entity lives,
   * and for a function its parameters, template parameters, return value and
   * exceptions, each with its documentation; for a variable, its type.
   *
   * @param {Entity} entity The entity.
   * @return {HTMLElement} The facts, as a list of terms and descriptions.
   */
  #facts(entity) {
    const graph = this.store.graph;
    const doc = entity.doc ?? {};
    const rows = [];
    const row = (term, ...descriptions) => rows.push(Dom.el('dt', { text: term }), ...descriptions);
    const code = (text) => Dom.el('code', { text });
    const described = (head, text) => Dom.el('dd', {}, head, text ? Dom.el('div', { class: 'doc-text' }, ...DocText.inline(text)) : null);
    const parent = entity.parent ? graph.entity(entity.parent) : null;
    if (parent) {
      const term = graph.kindClass(parent) === 'scope' ? graph.kindLabel(parent) : `Member of ${graph.kindLabel(parent).toLowerCase()}`;
      row(term, Dom.el('dd', {}, this.#link(parent)));
    }
    const kindClass = graph.kindClass(entity);
    if (kindClass === 'callable') {
      const docs = doc.params ?? [];
      const params = entity.params.length ? entity.params : UmlText.parameterTypes(entity.sig).map((type) => ({ name: '', type }));
      if (params.length) {
        row(
          'Parameters',
          ...params.map((p, i) => {
            const d = docs.find((x) => p.name && x.name === p.name) ?? (p.name ? null : docs[i]);
            const name = p.name || d?.name || '';
            return described(
              Dom.el('span', {}, code(name ? `${p.type} ${name}` : p.type), d?.dir ? Dom.el('span', { class: 'chip', text: d.dir }) : null),
              d?.text,
            );
          }),
        );
      }
      if (doc.tparams?.length) row('Template parameters', ...doc.tparams.map((t) => described(code(t.name), t.text)));
      const { returns } = UmlText.splitSignature(entity.sig);
      const structor = entity.kind === 'constructor' || entity.kind === 'destructor';
      if (!structor && returns && (returns !== 'void' || doc.returns)) row('Returns', described(code(returns), doc.returns));
      if (doc.throws?.length) row('Throws', ...doc.throws.map((t) => described(t.type ? code(t.type) : null, t.text)));
    } else if (kindClass === 'variable' && entity.sig) {
      row('Type', Dom.el('dd', {}, code(entity.sig)));
    }
    return rows.length ? Dom.el('dl', { class: 'facts' }, ...rows) : null;
  }

  /**
   * Say what is overridden for this entity alone: relation kinds and member
   * access levels that differ from what it would inherit.
   *
   * @param {Entity} entity The entity.
   * @return {?HTMLElement} The summary, or null when nothing is overridden.
   */
  #overrides(entity) {
    const graph = this.store.graph;
    const recipe = this.store.recipe;
    const describe = (what, label) => {
      const at = EntityOverrideCommand.find(recipe, what, entity.qname);
      if (at < 0) return null;
      const rule = recipe.rules[at];
      const name = (k) => (what === 'relations' ? (graph.relationKinds[k]?.label ?? k) : k);
      const parts = [...rule.show.map((k) => `${name(k)} shown`), ...rule.hide.map((k) => `${name(k)} hidden`)];
      return parts.length ? Dom.el('li', { text: `${label}: ${parts.join(', ')}` }) : null;
    };
    const items = [describe('relations', 'Relations'), describe('access', 'Members')].filter(Boolean);
    if (items.length === 0) return null;
    return this.#fold('overrides', 'Overridden here', items.length, [Dom.el('ul', { class: 'links' }, ...items)]);
  }

  /**
   * A part of the panel that folds away. Its heading says how many entries
   * it holds. It starts folded, or open when asked, and then stays as the
   * user leaves it while the panel redraws.
   *
   * @param {string} key Identifies the part, to keep its state while the
   * panel redraws.
   * @param {string|Node} title The heading.
   * @param {number} count How many entries it holds.
   * @param {Array<?Node>} content What it holds.
   * @param {boolean} [open] Whether it starts open.
   * @param {?Node} [tail] Something to put at the end of the heading line,
   * such as a switch.
   * @return {HTMLDetailsElement} The part.
   */
  #fold(key, title, count, content, open = false, tail = null) {
    const details = Dom.el(
      'details',
      { class: 'fold' },
      Dom.el('summary', {}, Dom.el('span', { class: 'fold-title' }, title, ` (${count})`), tail),
      ...content,
    );
    details.open = this.#folds.get(key) ?? open;
    details.addEventListener('toggle', () => this.#folds.set(key, details.open));
    return details;
  }

  /**
   * A quiet line saying where the actions are.
   *
   * @param {string} text The text.
   * @return {HTMLElement} The line.
   */
  static #hint(text) {
    return Dom.el('p', { class: 'muted hint', text });
  }

  /**
   * A link to an entity: following it reveals and selects the entity.
   *
   * @param {Entity} entity The entity.
   * @return {HTMLAnchorElement} The link.
   */
  #link(entity) {
    return Dom.el('a', {
      href: '#',
      text: entity.qname,
      on: {
        click: (e) => {
          e.preventDefault();
          this.#go(entity.id);
        },
      },
    });
  }

  /**
   * List what an entity, and everything inside it, uses and is used by: one
   * list each, most used first, or grouped by the namespace or class each
   * entry is in, or by relation kind, as the switch above them says.
   *
   * The lists follow the filters, as the picture does: a relation whose kind
   * or certainty is filtered out, or whose other end is hidden (generated,
   * excluded or a hidden member), is left out, and a note says how many and
   * why, with a button to list them too, faintly.
   *
   * @param {Entity} entity The entity.
   * @return {?HTMLElement} The lists, or null when there are none.
   */
  #relations(entity) {
    const graph = this.store.graph;
    const view = this.#views.view;
    const settings = this.store.recipe.settings;
    const inside = new Set([entity, ...graph.descendantsOf(entity)]);
    const why = (r, other) => {
      const reason = view.hiddenReason(other);
      if (reason === 'generated') return 'generated entities';
      if (reason === 'excluded' || reason === 'inherited') return 'excluded entities';
      if (reason === 'access') return 'hidden members';
      if (view.counts(r)) return null;
      return settings.certainty.includes(r.certainty) ? `${graph.relationLabel(r.kind)} off` : `${r.certainty} certainty off`;
    };
    const collect = (relations, endOf) => {
      const totals = new Map();
      const reasons = new Set();
      let hidden = 0;
      for (const r of relations) {
        const other = graph.entity(endOf(r));
        if (inside.has(other)) continue;
        const reason = why(r, other);
        if (reason !== null) {
          reasons.add(reason);
          hidden += 1;
          if (!this.#showFiltered) continue;
        }
        const t = totals.get(other.id) ?? { entity: other, weight: 0, kinds: new Map(), shown: false };
        t.weight += r.weight;
        t.kinds.set(r.kind, (t.kinds.get(r.kind) ?? 0) + r.weight);
        if (reason === null) t.shown = true;
        totals.set(other.id, t);
      }
      return { items: [...totals.values()].sort((a, b) => b.shown - a.shown || b.weight - a.weight), hidden, reasons };
    };
    const mine = [...inside];
    const uses = collect(mine.flatMap((e) => graph.outgoing(e)), (r) => r.to);
    const usedBy = collect(mine.flatMap((e) => graph.incoming(e)), (r) => r.from);
    if (uses.items.length + uses.hidden + usedBy.items.length + usedBy.hidden === 0) return null;
    return Dom.el(
      'div',
      { class: 'relations' },
      this.#list('uses', 'Uses', uses.items, this.#filteredNote(uses)),
      this.#list('usedby', 'Used by', usedBy.items, this.#filteredNote(usedBy)),
    );
  }

  /**
   * The toggle on a list's heading line for listing every relation, on by
   * default, or only those the filters draw. Both lists share it.
   *
   * @return {HTMLElement} The toggle.
   */
  #allToggle() {
    const label = 'All relations, including those the filters hide (faint)';
    return Dom.el(
      'span',
      { class: 'icon-switch small all-relations' },
      Dom.el(
        'button',
        {
          class: 'icon-choice',
          attrs: { type: 'button', role: 'switch', 'aria-checked': String(this.#showFiltered), 'aria-label': label, title: label },
          on: {
            click: (e) => {
              // The toggle sits in a heading that folds its list; clicking it must not fold.
              e.preventDefault();
              e.stopPropagation();
              this.#showFiltered = !this.#showFiltered;
              try {
                this.#storage?.setItem(EntityPanel.SCOPE_KEY, this.#showFiltered ? 'all' : 'filtered');
              } catch {
                // the choice still applies for this visit
              }
              this.render();
            },
          },
        },
        Dom.icon('eye'),
      ),
    );
  }

  /**
   * The note under a list that says how many of its relations the filters
   * hide in the picture, and why. The switch above the lists chooses whether
   * they are listed too.
   *
   * @param {{hidden: number, reasons: Set<string>}} found What the filters hid.
   * @return {?HTMLElement} The note, or null when nothing is hidden.
   */
  #filteredNote(found) {
    if (found.hidden === 0) return null;
    const n = found.hidden;
    const what = `${n} relation${n === 1 ? '' : 's'}`;
    const why = [...found.reasons].join(', ');
    return Dom.el('p', {
      class: 'muted filtered-note',
      text: this.#showFiltered
        ? `Faint: ${what} the filters hide in the picture (${why}).`
        : `${what} ${n === 1 ? 'is' : 'are'} hidden by the filters (${why}).`,
    });
  }

  /**
   * One of the Uses and Used by lists, grouped as its own switch, on its
   * heading line, says. Relation kinds read the right way round for each:
   * what the entity calls, what it is called by.
   *
   * @param {string} key Identifies the list.
   * @param {string} title Its heading.
   * @param {Array<{entity: Entity, weight: number, kinds: Map<string, number>, shown: boolean}>} items
   * The entries, most used first; shown is false for one only the filters'
   * hidden relations join, which is listed faintly.
   * @param {?HTMLElement} [note] Says what the filters hide from the list.
   * @return {?HTMLElement} The list, or null when it is empty and nothing
   * is hidden.
   */
  #list(key, title, items, note = null) {
    if (items.length === 0 && note === null) return null;
    const shownCount = this.#showFiltered ? items.length : items.filter((t) => t.shown).length;
    const mode = this.#grouping[key];
    const toggle = new IconSwitch(`Group ${title}`, EntityPanel.GROUPINGS, mode, (id) => {
      this.#grouping[key] = id;
      try {
        this.#storage?.setItem(`${EntityPanel.GROUPING_KEY}.${key}`, id);
      } catch {
        // the grouping still applies for this visit
      }
      this.render();
    });
    toggle.element.classList.add('small');
    const controls = Dom.el('span', { class: 'list-controls' }, this.#allToggle(), toggle.element);
    const graph = this.store.graph;
    // What uses the entity reads the relation backwards: "called by", not "calls".
    const label = (k) => (key === 'usedby' ? graph.relationInverse(k) : graph.relationLabel(k));
    const entry = (t, kind = null) =>
      Dom.el(
        'li',
        t.shown ? {} : { class: 'filtered', attrs: { title: 'Hidden by the filters' } },
        this.#link(t.entity),
        Dom.el('span', {
          class: 'muted',
          text: kind ? ` ×${t.kinds.get(kind)}` : ` ${[...t.kinds.keys()].map(label).join(', ')} ×${t.weight}`,
        }),
      );
    const capped = (list, make) => [
      Dom.el('ul', { class: 'links' }, ...list.slice(0, 40).map(make)),
      list.length > 40 ? Dom.el('p', { class: 'muted', text: `… and ${list.length - 40} more` }) : null,
    ];
    if (mode === 'flat')
      return this.#fold(key, title, shownCount, [...capped(items, (t) => entry(t)), note], false, controls);
    const groups = new Map();
    const put = (id, head, t) => {
      if (!groups.has(id)) groups.set(id, { head, items: [], weight: 0 });
      const g = groups.get(id);
      g.items.push(t);
      g.weight += t.weight;
    };
    if (mode === 'namespace') {
      for (const t of items) {
        const parent = t.entity.parent ? graph.entity(t.entity.parent) : null;
        put(parent?.id ?? '', parent?.qname ?? '(top level)', t);
      }
    } else {
      const order = [...RelationStyle.kinds, ...new Set(items.flatMap((t) => [...t.kinds.keys()]))];
      for (const kind of new Set(order))
        for (const t of items)
          if (t.kinds.has(kind)) put(kind, Dom.el('span', { class: 'group-head' }, RelationSwatch.of(graph, kind), label(kind)), t);
    }
    const ordered =
      mode === 'namespace' ? [...groups.entries()].sort((a, b) => b[1].weight - a[1].weight) : [...groups.entries()];
    const kindOf = mode === 'relation';
    return this.#fold(
      key,
      title,
      shownCount,
      [...ordered.map(([id, g]) =>
        Dom.el(
          'div',
          { class: 'group' },
          this.#fold(`${key}:${mode}:${id}`, g.head, g.items.length, capped(g.items, (t) => entry(t, kindOf ? id : null))),
        ),
      ), note],
      false,
      controls,
    );
  }

  /**
   * Make an entity visible and select it.
   *
   * @param {string} id The entity's id.
   */
  #go(id) {
    this.bus.execute(new NavigateCommand(id, this.#views.view));
  }
}
