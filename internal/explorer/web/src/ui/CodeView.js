import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { IconSwitch } from './IconSwitch.js';
import { CodeHighlighter } from '../notation/CodeHighlighter.js';
import { Flowchart } from '../derive/Flowchart.js';
import { Measures } from '../derive/Measures.js';
import { FlowCoverage } from '../derive/FlowCoverage.js';
import { FlowFolding } from '../derive/FlowFolding.js';

/**
 * Shows one function's code, or its control flow as a flowchart, switching
 * between the two. The code is shown with its lines numbered. When the site
 * has a coverage report, a switch shows what the tests ran: lines marked as
 * run or never run, and steps of the flowchart tinted the same way, with the
 * decisions that saw only some outcomes noted and the ways never taken
 * dashed. Double-clicking a step of the flowchart shows its lines in the
 * code.
 *
 * Like the inside view, the panel lies over the picture, leaving the
 * sidebar free, and is not part of the address: going back or forward
 * closes it. It can be opened over the inside view.
 */
export class CodeView extends Component {
  /** The key the choice of code or flowchart is stored under. @type {string} */
  static MODE_KEY = 'doxythings.code-mode';

  /** The key whether coverage is shown is stored under. @type {string} */
  static COVERAGE_KEY = 'doxythings.code-coverage';

  /** The site's source files. @type {SourceStore} */
  #sources;

  /** Creates the flowchart renderer, given its element and handlers. @type {function(HTMLElement, {select: function(?string): void, activate: function(string): void}): FlowchartRenderer} */
  #makeChart;

  /** Remembers the choice of code or flowchart. @type {?Storage} */
  #storage;

  /** Saves a picture as a file. @type {function(Blob, string): void} */
  #save;

  /** Draws the flowchart; made the first time it is shown, so it has a size. @type {?FlowchartRenderer} */
  #renderer = null;

  /** The frames collapsed in each function's flowchart, by the function's id, for this visit. @type {Map<string, Set<string>>} */
  #folds = new Map();

  /** The flowchart as drawn, with its collapsed frames as boxes. @type {?{nodes: object[], edges: object[]}} */
  #shown = null;

  /** The functions shown before this one, reached through their calls, the last most recent. @type {Entity[]} */
  #history = [];

  /** The functions of the project the one shown calls. @type {Entity[]} */
  #callees = [];

  /** The button back to the function shown before. @type {HTMLButtonElement} */
  #backButton;

  /** The function shown, or null when the panel is closed. @type {?Entity} */
  #entity = null;

  /** Its file's text, or null when the site does not have it. @type {?SourceText} */
  #source = null;

  /** The flowchart drawn, or null. @type {?{nodes: object[], edges: object[]}} */
  #chart = null;

  /** What is shown: "code" or "flowchart". @type {string} */
  #mode = 'code';

  /** Whether what the tests ran is shown, when the function has coverage. @type {boolean} */
  #coverage = true;

  /** The switch for coverage. @type {HTMLButtonElement} */
  #coverageButton;

  /** Identifies the latest opening, so a slow load for an earlier one is dropped. @type {number} */
  #request = 0;

  /** The heading, which names the function. @type {HTMLElement} */
  #title;

  /** Where the function is and what it measures. @type {HTMLElement} */
  #meta;

  /** The switch between code and flowchart. @type {IconSwitch} */
  #switch;

  /** The code. @type {HTMLElement} */
  #code;

  /** The element the flowchart is drawn in. @type {HTMLElement} */
  #surface;

  /** The tools that only apply to the flowchart. @type {HTMLButtonElement[]} */
  #chartTools;

  /** The hint under the panel. @type {HTMLElement} */
  #hint;

  /**
   * Create the panel.
   *
   * @param {HTMLDialogElement} root The dialog element, inside the canvas.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {{sources: SourceStore, makeChart: function(HTMLElement, object): FlowchartRenderer, window: Window, storage: ?Storage, save: function(Blob, string): void}} parts
   * What the panel works with: sources, the site's source files; makeChart,
   * which creates the flowchart renderer for an element, given what to do
   * when a step is clicked or double-clicked; window, the browser window,
   * whose history moves close the panel; storage, which remembers whether
   * code or flowchart was shown; and save, which saves a picture as a file.
   */
  constructor(root, store, bus, parts) {
    super(root, store, bus);
    this.#sources = parts.sources;
    this.#makeChart = parts.makeChart;
    this.#storage = parts.storage ?? null;
    this.#save = parts.save;
    try {
      if (this.#storage?.getItem(CodeView.MODE_KEY) === 'flowchart') this.#mode = 'flowchart';
      if (this.#storage?.getItem(CodeView.COVERAGE_KEY) === 'off') this.#coverage = false;
    } catch {
      // blocked storage: start with the code
    }
    parts.window.addEventListener('popstate', () => this.close());
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // close this panel only, not one under it
      this.close();
    });
  }

  /**
   * Whether a function can be shown: the graph saw its body.
   *
   * @param {Entity} entity The entity.
   * @return {boolean} True for a function with a body.
   */
  available(entity) {
    return entity.def !== null && this.store.graph.kindClass(entity) === 'callable';
  }

  /**
   * Whether the panel is showing a function.
   *
   * @return {boolean} True when it is open.
   */
  get isOpen() {
    return this.#entity !== null;
  }

  /**
   * What is shown.
   *
   * @return {string} "code" or "flowchart".
   */
  get mode() {
    return this.#mode;
  }

  /**
   * Whether what the tests ran is shown.
   *
   * @return {boolean} True when it is, for a function with coverage.
   */
  get coverageShown() {
    return this.#coverage && this.#entity?.coverage != null;
  }

  /**
   * Build the panel's parts: the heading with the switch and tools, the
   * line saying where the function is, the code, the flowchart and a hint.
   */
  render() {
    this.#title = Dom.el('strong', { class: 'code-title' });
    this.#backButton = this.#tool('back', 'Back to the function before', () => this.#goBack());
    this.#backButton.hidden = true;
    this.#switch = new IconSwitch(
      'Show the code or the flowchart',
      [
        { id: 'code', label: 'Code', icon: 'code' },
        { id: 'flowchart', label: 'Flowchart', icon: 'flowchart' },
      ],
      this.#mode,
      (mode) => this.show(mode),
    );
    this.#coverageButton = this.#tool('untested', 'Show what the tests ran', () => this.showCoverage(!this.#coverage));
    this.#coverageButton.setAttribute('aria-pressed', String(this.#coverage));
    this.#chartTools = [
      this.#tool('fold', 'Collapse every loop, try block and handler', () => this.foldAll(true)),
      this.#tool('unfold', 'Open every loop, try block and handler', () => this.foldAll(false)),
      this.#tool('fit', 'Fit to window', () => this.#renderer?.fit()),
      this.#tool('export', 'Save a picture of the flowchart', () => this.#export()),
    ];
    this.#meta = Dom.el('p', { class: 'code-meta muted' });
    this.#code = Dom.el('div', { class: 'code-pane', attrs: { tabindex: '0', 'aria-label': 'Code' } });
    this.#surface = Dom.el('div', { class: 'surface' });
    this.#hint = Dom.el('p', { class: 'code-hint muted' });
    Dom.clear(this.root);
    this.root.append(
      Dom.el(
        'header',
        {},
        this.#backButton,
        this.#title,
        this.#switch.element,
        this.#coverageButton,
        ...this.#chartTools,
        Dom.el('button', { class: 'close', text: 'Close', on: { click: () => this.close() } }),
      ),
      this.#meta,
      Dom.el('div', { class: 'code-body' }, this.#code, this.#surface),
      this.#hint,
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
   * Nothing in the store changes what the panel shows.
   */
  update() {}

  /**
   * Show a function's code or flowchart, whichever was shown last.
   *
   * @param {Entity} entity The function. Nothing happens when the graph saw
   * no body of it.
   * @param {boolean} [onward] Whether it was reached from a call in the
   * function shown, which Back then returns to; otherwise the way back is
   * forgotten.
   * @return {Promise<void>} Settles once it is shown.
   */
  async open(entity, onward = false) {
    if (!this.available(entity)) return;
    const request = ++this.#request;
    if (!onward) this.#history = [];
    this.#backButton.hidden = this.#history.length === 0;
    this.#entity = entity;
    this.#callees = this.#calleesOf(entity);
    const kind = this.store.graph.kindLabel(entity).toLowerCase();
    Dom.clear(this.#title);
    this.#title.append(`Code of ${kind} `, Dom.el('code', { text: entity.qname }));
    this.#coverageButton.hidden = entity.coverage === null;
    const def = entity.def;
    const where = `${def.file}:${def.line}${def.endLine && def.endLine !== def.line ? `–${def.endLine}` : ''}`;
    this.#meta.textContent = [where, Measures.describe(entity), Measures.describeCoverage(entity)].filter(Boolean).join(' · ');
    if (!this.root.open) this.root.show();
    this.root.querySelector('button.close').focus();
    this.#source = null;
    this.#chart = null;
    this.#shown = null;
    Dom.clear(this.#code);
    const source = await this.#sources.file(def.file);
    if (request !== this.#request) return;
    this.#source = source;
    this.#chart = Flowchart.build(entity, source);
    this.#drawCode(null);
    await this.show(this.#mode);
  }

  /**
   * Switch between the code and the flowchart, and remember the choice.
   *
   * @param {string} mode "code" or "flowchart".
   * @param {?number[]} [lines] For the code, the first and last line to
   * mark and scroll to.
   * @return {Promise<void>} Settles once it is shown.
   */
  async show(mode, lines = null) {
    this.#mode = mode === 'flowchart' ? 'flowchart' : 'code';
    try {
      this.#storage?.setItem(CodeView.MODE_KEY, this.#mode);
    } catch {
      // the choice still applies for this visit
    }
    this.#switch.show(this.#mode);
    const chart = this.#mode === 'flowchart';
    this.#code.hidden = chart;
    this.#surface.hidden = !chart;
    for (const t of this.#chartTools) t.hidden = !chart;
    this.root.dataset.mode = this.#mode;
    this.#hint.textContent = this.#hintText();
    if (this.#entity === null) return;
    if (!chart) {
      if (lines !== null) this.#mark(lines);
      return;
    }
    this.#renderer ??= this.#makeChart(this.#surface, {
      select: (id) => {
        this.#renderer?.select(id);
        this.#showCalls(id);
      },
      activate: (id) => {
        const part = this.#shown?.nodes.find((n) => n.id === id) ?? this.#shown?.edges.find((e) => e.id === id);
        if (part?.lines) this.show('code', part.lines);
      },
      toggle: (id) => this.toggleFrame(id),
    });
    await this.#draw();
  }

  /**
   * Draw the flowchart with its collapsed frames as boxes.
   *
   * @param {?{id: string, x: number, y: number}} [anchor] A box to keep
   * where it is on the screen, or null to show the chart afresh.
   * @return {Promise<void>} Settles once it is drawn.
   */
  async #draw(anchor = null) {
    if (this.#chart === null || this.#renderer === null || this.#entity === null) return;
    const folded = FlowFolding.fold(this.#chart, this.#foldsOf(this.#entity), this.#flowCoverage());
    this.#shown = folded.chart;
    await this.#renderer.show(folded.chart, folded.coverage, anchor);
  }

  /**
   * The frames collapsed in a function's flowchart: at first its exception
   * handlers, so the normal way through reads first.
   *
   * @param {Entity} entity The function, whose flowchart is the one shown.
   * @return {Set<string>} The frames, which may be changed.
   */
  #foldsOf(entity) {
    if (!this.#folds.has(entity.id)) {
      const handlers = (this.#chart?.nodes ?? []).filter((n) => n.kind === 'catch-frame').map((n) => n.id);
      this.#folds.set(entity.id, new Set(handlers));
    }
    return this.#folds.get(entity.id);
  }

  /**
   * Collapse a frame of the flowchart, or open it, keeping it where it is
   * on the screen.
   *
   * @param {string} id The frame.
   * @return {Promise<void>} Settles once the flowchart is drawn again.
   */
  async toggleFrame(id) {
    if (this.#entity === null || this.#chart === null) return;
    const folds = this.#foldsOf(this.#entity);
    if (folds.has(id)) folds.delete(id);
    else folds.add(id);
    await this.#draw(this.#renderer?.anchorOf(id) ?? null);
  }

  /**
   * Collapse every frame of the flowchart, or open every one.
   *
   * @param {boolean} shut Whether to collapse them.
   * @return {Promise<void>} Settles once the flowchart is drawn again.
   */
  async foldAll(shut) {
    if (this.#entity === null || this.#chart === null) return;
    const folds = this.#foldsOf(this.#entity);
    folds.clear();
    if (shut) for (const id of FlowFolding.frames(this.#chart)) folds.add(id);
    await this.#draw();
  }

  /**
   * The functions of the project a function calls that have code to show.
   *
   * @param {Entity} entity The function.
   * @return {Entity[]} The functions, each once.
   */
  #calleesOf(entity) {
    const graph = this.store.graph;
    const out = new Map();
    for (const r of graph.outgoing(entity)) {
      if (r.kind !== 'calls') continue;
      const callee = graph.entity(r.to);
      if (callee && this.available(callee)) out.set(callee.id, callee);
    }
    return [...out.values()];
  }

  /**
   * The functions a step of the flowchart calls, as far as its text tells:
   * those of the function's callees whose name is followed by a bracket.
   *
   * @param {string} label The step's text.
   * @return {Entity[]} The functions, the one shown first when it calls
   * itself.
   */
  callsIn(label) {
    const named = (e) => new RegExp(`(^|[^\\w])${e.name.replace(/[^\w]/g, '\\$&')}\\s*[(<{]`).test(label);
    const self = this.#entity !== null && named(this.#entity) ? [this.#entity] : [];
    return [...self, ...this.#callees.filter((e) => e !== this.#entity && named(e))];
  }

  /**
   * Say which functions a chosen step calls, each a link to its code, or
   * give the hint again when none is chosen or it calls none.
   *
   * @param {?string} id The chosen step, or null.
   */
  #showCalls(id) {
    const node = id === null ? null : this.#shown?.nodes.find((n) => n.id === id);
    const calls = node ? this.callsIn(node.label) : [];
    Dom.clear(this.#hint);
    if (calls.length === 0) {
      this.#hint.textContent = this.#hintText();
      return;
    }
    this.#hint.append('Calls: ');
    calls.forEach((callee, i) => {
      if (i > 0) this.#hint.append(', ');
      if (callee === this.#entity) {
        this.#hint.append(Dom.el('code', { text: `${callee.name} ↻`, attrs: { title: 'Calls itself' } }));
        return;
      }
      this.#hint.append(
        Dom.el('a', {
          class: 'call',
          attrs: { href: '#', title: `Show the code of ${callee.qname}` },
          on: {
            click: (e) => {
              e.preventDefault();
              this.#history.push(this.#entity);
              this.open(callee, true);
            },
          },
          text: callee.name,
        }),
      );
    });
  }

  /**
   * Go back to the function shown before this one.
   *
   * @return {Promise<void>} Settles once it is shown.
   */
  async #goBack() {
    const previous = this.#history.pop();
    if (previous) await this.open(previous, true);
  }

  /**
   * Show or hide what the tests ran, in the code and the flowchart, and
   * remember the choice.
   *
   * @param {boolean} on Whether to show it.
   * @return {Promise<void>} Settles once the flowchart, if shown, is redrawn.
   */
  async showCoverage(on) {
    this.#coverage = on;
    try {
      this.#storage?.setItem(CodeView.COVERAGE_KEY, on ? 'on' : 'off');
    } catch {
      // the choice still applies for this visit
    }
    this.#coverageButton.setAttribute('aria-pressed', String(on));
    this.#code.classList.toggle('no-coverage', !on);
    this.#hint.textContent = this.#hintText();
    if (this.#entity !== null && this.#mode === 'flowchart' && this.#renderer !== null && this.#chart !== null)
      await this.#draw();
  }

  /**
   * What the tests ran of the flowchart, when it is shown.
   *
   * @return {?{steps: Map<string, string>, branches: Map<string, object>, untaken: Set<string>}}
   * The coverage, or null when it is hidden or the function has none.
   */
  #flowCoverage() {
    if (!this.coverageShown || this.#chart === null) return null;
    const file = this.#entity.def.file;
    return FlowCoverage.of(this.#chart, this.store.graph.coverageOf(file), this.store.graph.branchesOf(file));
  }

  /**
   * The hint for what is shown.
   *
   * @return {string} The hint.
   */
  #hintText() {
    if (this.#entity !== null && this.#source === null) {
      return this.#sources.available
        ? `The code of ${this.#entity.def.file} is not in this site.`
        : 'This site was built without the code; build it with doxythings explore --sources to see it.';
    }
    if (this.#mode === 'flowchart')
      return this.coverageShown
        ? 'Green steps ran in the tests, amber in part, red never; red dashed ways were never taken. Click a step to see what it calls; double-click it to see its code; click the arrows at the right of a frame’s title to collapse or open it.'
        : 'Click a step to see what it calls; double-click it to see its code; click the arrows at the right of a frame’s title to collapse or open it. Macros are shown as written, one step each.';
    return this.coverageShown ? 'Green lines ran in the tests; red ones never did. The number is how many times.' : '';
  }

  /**
   * Close the panel.
   */
  close() {
    if (this.#entity === null) return;
    this.#entity = null;
    this.#history = [];
    this.#request += 1;
    this.root.close();
  }

  /**
   * Draw the function's lines, numbered, coloured and marked with how often
   * the tests ran them.
   *
   * @param {?number[]} marked The first and last line to mark, or null.
   */
  #drawCode(marked) {
    Dom.clear(this.#code);
    this.#code.classList.toggle('no-coverage', !this.#coverage);
    const entity = this.#entity;
    if (this.#source === null) {
      this.#code.append(Dom.el('p', { class: 'muted code-missing', text: this.#hintText() }));
      return;
    }
    const def = entity.def;
    const runs = this.store.graph.coverageOf(def.file);
    const highlighter = new CodeHighlighter();
    for (const { number, text } of this.#source.range(def.line, def.endLine || def.line)) {
      const n = runs.get(number);
      const hits = n === undefined ? '' : n === 0 ? 'miss' : 'hit';
      this.#code.append(
        Dom.el(
          'div',
          { class: `code-line ${hits}`.trim(), data: { line: String(number) } },
          Dom.el('span', { class: 'ln', text: String(number) }),
          Dom.el('span', {
            class: 'runs',
            text: n === undefined ? '' : n === 0 ? '0' : n > 999 ? '999+' : String(n),
            attrs: n === undefined ? {} : { title: n === 0 ? 'Never run by the tests' : `Run ${n} times by the tests` },
          }),
          Dom.el(
            'span',
            { class: 'src' },
            ...highlighter.line(text).map((p) => (p.kind ? Dom.el('span', { class: `tok-${p.kind}`, text: p.text }) : p.text)),
          ),
        ),
      );
    }
    if (marked !== null) this.#mark(marked);
  }

  /**
   * Mark some lines and scroll them into view.
   *
   * @param {number[]} lines The first and last line.
   */
  #mark(lines) {
    let first = null;
    for (const row of this.#code.querySelectorAll('.code-line')) {
      const n = Number(row.dataset.line);
      const on = n >= lines[0] && n <= lines[1];
      row.classList.toggle('marked', on);
      if (on && first === null) first = row;
    }
    first?.scrollIntoView({ block: 'center' });
  }

  /**
   * Save a picture of the flowchart.
   *
   * @return {Promise<void>} Settles once the picture is handed over.
   */
  async #export() {
    if (this.#renderer === null || this.#entity === null) return;
    this.#save(await this.#renderer.image(), `flowchart-${this.#entity.name}.png`);
  }
}
