import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { FilterPanel } from './FilterPanel.js';
import { RelationSwatch } from './RelationSwatch.js';
import { RelationStyle } from '../render/RelationStyle.js';
import { SelectCommand } from '../state/SelectCommand.js';

/**
 * Shows how one class works inside: its methods and fields as boxes in a
 * frame named after the class, with the calls, reads and writes between them,
 * laid out with the panel's own layout choice. The main view leaves those
 * lines out, as they would cross the class's rows.
 *
 * Beside the picture is what the analysis found: members nothing uses,
 * methods that could be private, const or static, fields only constructors
 * set, and whether the members fall into groups that have nothing to do with
 * each other, which the picture tints. The line kinds drawn are chosen here,
 * apart from the main filter, and what is outside the class can be drawn
 * around it.
 *
 * The panel lies over the main picture and leaves the sidebar free, so
 * clicking a member or a line shows it there. It changes nothing in the
 * recipe and is not part of the address; going back or forward, or any
 * change to the view behind it other than a filter, closes it.
 */
export class InsideView extends Component {
  /** The colours that tint the groups of members, in turn. @type {string[]} */
  static GROUP_COLOURS = ['#2f9e44', '#e8590c', '#7048e8', '#1098ad', '#d6336c', '#f59f00'];

  /** Builds the view of a class. @type {InsideViewBuilder} */
  #builder;

  /** Finds what is worth pointing out in a class. @type {ClassAnalysis} */
  #analysis;

  /** Lays the view out, with a choice of its own. @type {LayoutSwitcher} */
  #layouts;

  /** Decides what the boxes look like: members as boxes, with notes and flags. @type {UmlNotation} */
  #notation;

  /** Creates the renderer, given the element, the notation and the handlers. @type {function(HTMLElement, UmlNotation, RendererHandlers): Renderer} */
  #makeRenderer;

  /** Draws the view; made the first time the panel opens, so it has a size. @type {?Renderer} */
  #renderer = null;

  /** Shows documentation. @type {DocModal} */
  #docs;

  /** Shows a function's code, which double-clicking a method opens. @type {?CodeView} */
  #code;

  /** The note over the line under the pointer. @type {?LineTip} */
  #tip;

  /** Saves a picture as a file. @type {function(Blob, string): void} */
  #save;

  /** The class shown, or null when the panel is closed. @type {?Entity} */
  #type = null;

  /** Whether base classes' members are shown. @type {boolean} */
  #inherited = false;

  /** Whether what is outside the class is drawn around it. @type {boolean} */
  #neighbours = false;

  /** The relation kinds left out; kept while the page is open. @type {Set<string>} */
  #hidden = new Set();

  /** The recipe when the panel was drawn, to tell a change of filter from other changes. @type {?Recipe} */
  #recipe = null;

  /** The view drawn last. @type {?View} */
  #view = null;

  /** How many lines each member has to and from the rest of the code, by id. @type {Map<string, {in: number, out: number}>} */
  #outside = new Map();

  /** The findings by member id, most urgent first. @type {Map<string, Finding[]>} */
  #findings = new Map();

  /** Identifies the latest layout request, so older ones are dropped. @type {number} */
  #request = 0;

  /** The element the picture is drawn in. @type {HTMLElement} */
  #surface;

  /** The heading, which names the class. @type {HTMLElement} */
  #title;

  /** The row of line kinds to draw. @type {HTMLElement} */
  #kinds;

  /** The list of findings beside the picture. @type {HTMLElement} */
  #aside;

  /** The switch for inherited members. @type {HTMLButtonElement} */
  #inheritedButton;

  /** The switch for what is outside the class. @type {HTMLButtonElement} */
  #neighboursButton;

  /**
   * Create the panel.
   *
   * @param {HTMLDialogElement} root The dialog element, inside the canvas.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {{builder: InsideViewBuilder, analysis: ClassAnalysis, notation: function(function(Entity): string, function(Entity): ?{text: string, tone: string}): UmlNotation, layouts: function(UmlNotation): LayoutSwitcher, makeRenderer: function(HTMLElement, UmlNotation, RendererHandlers): Renderer, docs: DocModal, code: ?CodeView, window: Window, tip: ?LineTip, save: function(Blob, string): void}} parts
   * What the panel works with: builder, which builds the view of a class;
   * analysis, which finds what is worth pointing out; notation, which creates
   * the notation given the note and the flag to write on each member;
   * layouts, which creates the panel's own layout choice for that notation;
   * makeRenderer, which creates the renderer for an element; docs, which
   * shows documentation; code, which shows a method's code when it is
   * double-clicked (without it, its documentation shows); window, the
   * browser window, whose history moves close the panel; tip, the note over
   * a line under the pointer; and save, which saves a picture as a file.
   */
  constructor(root, store, bus, parts) {
    super(root, store, bus);
    this.#builder = parts.builder;
    this.#analysis = parts.analysis;
    this.#notation = parts.notation(
      (e) => this.note(e),
      (e) => this.flag(e),
    );
    this.#layouts = parts.layouts(this.#notation);
    this.#makeRenderer = parts.makeRenderer;
    this.#docs = parts.docs;
    this.#code = parts.code ?? null;
    this.#tip = parts.tip ?? null;
    this.#save = parts.save;
    parts.window.addEventListener('popstate', () => this.close());
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      this.close();
    });
  }

  /**
   * How many lines a member has to and from the rest of the code, as a short
   * note for its box.
   *
   * @param {Entity} entity The member.
   * @return {string} Such as "2 in · 5 out", or "" when it has none.
   */
  note(entity) {
    const t = this.#outside.get(entity.id);
    if (!t) return '';
    return [t.in > 0 ? `${t.in} in` : '', t.out > 0 ? `${t.out} out` : ''].filter(Boolean).join(' · ');
  }

  /**
   * The most urgent finding about a member, as a word or two for its box.
   *
   * @param {Entity} entity The member.
   * @return {?{text: string, tone: string}} The flag, or null for none.
   */
  flag(entity) {
    const f = this.#findings.get(entity.id)?.[0];
    return f ? { text: f.short, tone: f.level === 'warn' ? 'warn' : 'accent' } : null;
  }

  /**
   * Whether an entity has an inside view.
   *
   * @param {Entity} entity The entity.
   * @return {boolean} True for a class with members.
   */
  available(entity) {
    return this.#builder.available(entity);
  }

  /**
   * Find a line of the panel's picture, so the sidebar can describe it.
   *
   * @param {string} id The line's id.
   * @return {?ViewEdge} The line, or null when the panel is closed or has
   * no such line.
   */
  edge(id) {
    return this.#type === null ? null : (this.#view?.edge(id) ?? null);
  }

  /**
   * Build the panel's parts: the heading with its controls, the row of line
   * kinds, the picture and the findings beside it.
   */
  render() {
    this.#title = Dom.el('strong', { class: 'inside-title' });
    this.#neighboursButton = this.#toggle('neighbours', 'Show what is outside the class and joined to it', () => {
      this.#neighbours = !this.#neighbours;
      return this.#neighbours;
    });
    this.#inheritedButton = this.#toggle('inherited', 'Show inherited members', () => {
      this.#inherited = !this.#inherited;
      return this.#inherited;
    });
    this.#kinds = Dom.el('div', { class: 'inside-kinds', attrs: { role: 'group', 'aria-label': 'Line kinds to draw' } });
    this.#surface = Dom.el('div', { class: 'surface' });
    this.#aside = Dom.el('aside', { class: 'inside-findings', attrs: { 'aria-label': 'Findings' } });
    Dom.clear(this.root);
    this.root.append(
      Dom.el(
        'header',
        {},
        this.#title,
        this.#kinds,
        this.#neighboursButton,
        this.#inheritedButton,
        this.#tool('fit', 'Fit to window', () => this.#renderer?.fit()),
        this.#tool('export', 'Save a picture of the inside view', () => this.#export()),
        Dom.el(
          'select',
          {
            class: 'layout-choice',
            attrs: { 'aria-label': 'Inside view layout', title: 'Layout: how the boxes are arranged' },
            on: {
              change: (e) => {
                this.#layouts.choose(e.target.value);
                this.#draw(true);
              },
            },
          },
          ...this.#layouts.choices.map(({ id, label }) =>
            Dom.el('option', { value: id, text: label, selected: id === this.#layouts.current }),
          ),
        ),
        Dom.el('button', { class: 'close', text: 'Close', on: { click: () => this.close() } }),
      ),
      Dom.el('div', { class: 'inside-body' }, this.#surface, this.#aside),
    );
  }

  /**
   * An icon button for the heading.
   *
   * @param {string} icon The icon's name.
   * @param {string} label What it does, shown on hover.
   * @param {function(): void} onClick What to do when it is clicked.
   * @return {HTMLButtonElement} The button.
   */
  #tool(icon, label, onClick) {
    return Dom.el(
      'button',
      { class: `tool ${icon}`, attrs: { type: 'button', title: label, 'aria-label': label }, on: { click: onClick } },
      Dom.icon(icon),
    );
  }

  /**
   * An icon button that turns something on and off and redraws.
   *
   * @param {string} icon The icon's name.
   * @param {string} label What it shows, on hover.
   * @param {function(): boolean} flip Turns it over and returns the new state.
   * @return {HTMLButtonElement} The button.
   */
  #toggle(icon, label, flip) {
    const button = this.#tool(icon, label, () => {
      button.setAttribute('aria-pressed', String(flip()));
      this.#draw(true);
    });
    button.setAttribute('aria-pressed', 'false');
    return button;
  }

  /**
   * Follow the store: the selection lights up here too, a change of filter
   * redraws the panel, and any other change to the view behind closes it.
   *
   * @param {{recipe: boolean, selection: boolean}} change What changed.
   */
  update(change) {
    if (this.#type === null) return;
    const recipe = this.store.recipe;
    const settingsOnly = this.#recipe !== null && recipe.withSettings(this.#recipe.settings.toJSON()).equals(this.#recipe);
    if (change.recipe && !settingsOnly) return this.close();
    this.#recipe = recipe;
    if (change.recipe) this.#draw(false);
    else if (change.selection) this.#select();
  }

  /**
   * Whether the panel is showing a class.
   *
   * @return {boolean} True when it is open.
   */
  get isOpen() {
    return this.#type !== null;
  }

  /**
   * Show the inside of a class.
   *
   * @param {Entity} type The class. Nothing happens when it has no members.
   */
  open(type) {
    if (!this.#builder.available(type)) return;
    this.#type = type;
    this.#recipe = this.store.recipe;
    const kind = this.store.graph.kindLabel(type).toLowerCase();
    Dom.clear(this.#title);
    this.#title.append(`Inside ${kind} `, Dom.el('code', { text: type.qname }));
    this.#inheritedButton.disabled = this.#builder.bases(type).length === 0;
    if (!this.root.open) this.root.show();
    this.#renderer ??= this.#makeRenderer(this.#surface, this.#notation, {
      select: (id, additive) => {
        if (this.store.graph.entity(id) !== null || this.edge(id) !== null)
          this.bus.execute(new SelectCommand(id, additive ? 'toggle' : 'replace'));
      },
      activate: (id) => {
        const entity = this.store.graph.entity(id);
        if (entity === null) return;
        if (this.#code?.available(entity)) this.#code.open(entity);
        else this.#docs.open(entity);
      },
      context: () => {},
      background: () => this.bus.execute(new SelectCommand(null)),
      hover: (id, x, y) => this.#tip?.show(id === null ? null : this.edge(id), x, y),
    });
    this.#draw(true);
    this.root.querySelector('button.close').focus();
  }

  /**
   * Close the panel.
   */
  close() {
    if (this.#type === null) return;
    this.#type = null;
    this.#request += 1;
    this.#tip?.hide();
    this.root.close();
  }

  /**
   * Build the class's view, analyse it, lay it out and draw it.
   *
   * @param {boolean} fit Whether to fit it on screen.
   * @return {Promise<void>} Settles once it is drawn, or dropped for a later
   * drawing.
   */
  async #draw(fit) {
    const type = this.#type;
    if (type === null) return;
    const built = this.#builder.build(type, this.store.recipe.settings, {
      inherited: this.#inherited,
      neighbours: this.#neighbours,
      hidden: this.#hidden,
    });
    const found = this.#analysis.analyse(type, built.members, built.inherited);
    this.#outside = built.outside;
    this.#findings = new Map();
    const rank = (f) => (f.level === 'warn' ? 0 : 1);
    for (const f of [...found.findings].sort((a, b) => rank(a) - rank(b))) {
      if (!this.#findings.has(f.id)) this.#findings.set(f.id, []);
      this.#findings.get(f.id).push(f);
    }
    this.#showKinds(built.kinds);
    this.#showFindings(found);
    const request = ++this.#request;
    const layout = await this.#layouts.layout(built.view);
    if (request !== this.#request) return;
    this.#view = built.view;
    this.#renderer.render(built.view, layout, this.store.selection, fit);
    const glows = new Map();
    const colours = InsideView.GROUP_COLOURS;
    for (const [id, group] of found.groups) glows.set(id, { colour: colours[group % colours.length], opacity: 0.28 });
    this.#renderer.underlay(glows);
    this.#select();
  }

  /**
   * Draw the row of line kinds: one switch per kind the class's lines use,
   * showing the kind's line, on unless turned off here.
   *
   * @param {Set<string>} present The kinds the view has lines of.
   */
  #showKinds(present) {
    const graph = this.store.graph;
    const order = [...RelationStyle.kinds, ...[...present].filter((k) => !RelationStyle.kinds.includes(k)).sort()];
    Dom.clear(this.#kinds);
    for (const kind of order.filter((k) => present.has(k))) {
      const label = `${graph.relationLabel(kind)}: ${FilterPanel.MEANING[kind] ?? `A ${graph.relationLabel(kind)} B.`}`;
      this.#kinds.append(
        Dom.el(
          'button',
          {
            class: 'kind-chip',
            data: { kind },
            attrs: { type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(!this.#hidden.has(kind)) },
            on: {
              click: () => {
                if (this.#hidden.has(kind)) this.#hidden.delete(kind);
                else this.#hidden.add(kind);
                this.#draw(false);
              },
            },
          },
          RelationSwatch.of(graph, kind),
        ),
      );
    }
  }

  /**
   * List the findings beside the picture, after a word on how the members
   * group. Clicking one selects its member.
   *
   * @param {{findings: Finding[], groupCount: number, alone: number}} found
   * What the analysis found.
   */
  #showFindings(found) {
    const graph = this.store.graph;
    const summary =
      found.groupCount > 1
        ? `The members fall into ${found.groupCount} groups that do not use each other, tinted in the picture. A class that splits like this may be doing more than one job.`
        : found.groupCount === 1
          ? 'The members work together as one group.'
          : 'No member uses another.';
    const one = found.alone === 1;
    const alone = found.alone > 0 ? ` ${found.alone} member${one ? '' : 's'} use${one ? 's' : ''} no other member.` : '';
    Dom.clear(this.#aside);
    this.#aside.append(Dom.el('h4', { text: 'Findings' }), Dom.el('p', { class: 'muted', text: summary + alone }));
    if (found.findings.length === 0) {
      this.#aside.append(Dom.el('p', { class: 'muted', text: 'Nothing else stands out.' }));
      return;
    }
    const list = Dom.el('ul', { class: 'findings' });
    for (const f of found.findings) {
      const entity = graph.entity(f.id);
      list.append(
        Dom.el(
          'li',
          {},
          Dom.el(
            'button',
            {
              class: `finding ${f.level}`,
              attrs: { type: 'button', title: `Select ${entity.name}` },
              on: { click: () => this.bus.execute(new SelectCommand(f.id)) },
            },
            Dom.el('span', { class: 'finding-tag', text: f.short }),
            Dom.el('span', { text: f.text }),
          ),
        ),
      );
    }
    this.#aside.append(list, Dom.el('p', { class: 'muted hint', text: 'Worked out from the lines alone: a hint, not a verdict.' }));
  }

  /**
   * Save a picture of the panel's view.
   *
   * @return {Promise<void>} Settles once the picture is handed over.
   */
  async #export() {
    if (this.#renderer === null || this.#type === null) return;
    this.#save(await this.#renderer.image(), `inside-${this.#type.name}.png`);
  }

  /**
   * Mark the selected members and light up their lines.
   */
  #select() {
    if (this.#renderer === null || this.#view === null) return;
    const selection = this.store.selection;
    this.#renderer.select(selection);
    const lines = this.#view.edges.filter((e) => selection.has(e.id) || selection.has(e.from.id) || selection.has(e.to.id));
    if (lines.length === 0) return this.#renderer.highlight(null, new Set());
    const ends = new Set(lines.flatMap((e) => [e.from.id, e.to.id]));
    this.#renderer.highlight(new Set(lines.map((e) => e.id)), ends);
  }
}
