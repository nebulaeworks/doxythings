import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { IconSwitch } from './IconSwitch.js';
import { FocusRule } from '../recipe/FocusRule.js';
import { FocusCommand } from '../state/FocusCommand.js';
import { FocusDefaults } from '../state/FocusDefaults.js';
import { SelectCommand } from '../state/SelectCommand.js';

/**
 * The bar over the picture while a focus is on. It names each focused
 * entity, with how deep the focus on it looks, and holds the choices that
 * apply to the whole focus: which way to follow relations and which
 * relations to follow. Changing a choice changes the focus rules in place,
 * as one step Undo takes back.
 *
 * Hovering an entity's name lights its box; clicking it selects the box and
 * brings it to the middle. The bar is hidden when there is no focus.
 */
export class FocusBar extends Component {
  /** How many focused entities are named in the bar before they fold into a list. @type {number} */
  static CHIPS = 4;

  /** The ways a focus can follow relations, with their icons. @type {Array<{id: string, label: string, icon: string}>} */
  static DIRECTIONS = Object.freeze([
    { id: 'both', label: 'Both ways', icon: 'neighbours' },
    { id: 'out', label: 'What it uses', icon: 'fan-out' },
    { id: 'in', label: 'What uses it', icon: 'fan-in' },
  ]);

  /** The picture, to light and centre on boxes. @type {Canvas} */
  #canvas;

  /** The choices a new focus starts with. @type {FocusDefaults} */
  #defaults;

  /**
   * Create the bar.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {Canvas} canvas The picture.
   * @param {FocusDefaults} defaults The choices a new focus starts with,
   * which follow what is chosen here.
   */
  constructor(root, store, bus, canvas, defaults) {
    super(root, store, bus);
    this.#canvas = canvas;
    this.#defaults = defaults;
  }

  /**
   * Redraw when the recipe changes.
   *
   * @param {{recipe: boolean, selection: boolean}} change What changed.
   */
  update(change) {
    if (change.recipe) this.render();
  }

  /**
   * Draw the bar from the focus rules of the recipe.
   */
  render() {
    const focus = FocusCommand.rules(this.store.recipe);
    this.root.hidden = focus.length === 0;
    Dom.clear(this.root);
    if (focus.length === 0) return;
    const chips = focus.map(({ rule, index }) => this.#chip(rule, index));
    const list =
      chips.length > FocusBar.CHIPS
        ? Dom.el(
            'details',
            { class: 'focus-more' },
            Dom.el('summary', { text: `${chips.length} in focus` }),
            Dom.el('div', { class: 'focus-list' }, ...chips),
          )
        : Dom.el('div', { class: 'focus-chips' }, ...chips);
    const rules = focus.map((f) => f.rule);
    Dom.append(
      this.root,
      Dom.el('span', { class: 'focus-title', attrs: { title: 'The view shows only what is around these entities' } }, Dom.icon('target'), 'Focus'),
      list,
      rules.length > 1 ? this.#stepper('All', null, (by) => this.#stepAll(by)) : null,
      this.#direction(rules),
      this.#relations(rules),
      Dom.el(
        'button',
        {
          class: 'focus-clear',
          attrs: { type: 'button', title: 'End the focus (Esc)', 'aria-label': 'End the focus' },
          on: { click: () => this.bus.execute(FocusCommand.clear()) },
        },
        Dom.icon('close'),
      ),
    );
  }

  /**
   * The chip of one focused entity: its name, its depth and a button that
   * takes it out of the focus.
   *
   * @param {FocusRule} rule Its focus rule.
   * @param {number} index Where the rule is in the recipe.
   * @return {HTMLElement} The chip.
   */
  #chip(rule, index) {
    const graph = this.store.graph;
    const matched = rule.match.select(graph);
    const ids = new Set(matched.map((e) => e.id));
    const qname = rule.match.toJSON().qname;
    const name =
      matched.length === 1 && qname === matched[0].qname
        ? qname.split(graph.separator).slice(-2).join(graph.separator)
        : rule.match.describe();
    const show = (on) => this.#canvas.spot(on ? ids : null);
    return Dom.el(
      'span',
      { class: 'focus-chip', data: { index: String(index) } },
      Dom.el('button', {
        class: 'chip-name',
        text: name,
        attrs: { type: 'button', title: `${rule.describe()}. Click to go to it.` },
        on: {
          mouseenter: () => show(true),
          mouseleave: () => show(false),
          click: () => {
            if (matched.length === 0) return;
            this.bus.execute(new SelectCommand(matched[0].id));
            this.#canvas.centerOn(matched[0].id);
          },
        },
      }),
      this.#stepper(name, rule.hops, (by) => this.#step(index, rule, by)),
      Dom.el(
        'button',
        {
          class: 'chip-remove',
          attrs: { type: 'button', title: 'Remove from focus', 'aria-label': `Remove ${name} from focus` },
          on: {
            click: () => {
              show(false);
              this.bus.execute(FocusCommand.removeAt(index));
            },
          },
        },
        Dom.icon('close'),
      ),
    );
  }

  /**
   * A depth control: minus, the depth, plus.
   *
   * @param {string} what What it sets the depth of, for its labels.
   * @param {?number} hops The depth shown, or null to show none.
   * @param {function(number): void} step Called with +1 or -1.
   * @return {HTMLElement} The control.
   */
  #stepper(what, hops, step) {
    const button = (by, text, title) =>
      Dom.el('button', {
        class: 'step',
        text,
        attrs: { type: 'button', title, 'aria-label': `${title}: ${what}` },
        on: { click: () => step(by) },
      });
    return Dom.el(
      'span',
      { class: 'focus-stepper', attrs: { role: 'group', 'aria-label': `Depth of ${what}` } },
      button(-1, '−', 'Fewer hops'),
      hops === null
        ? Dom.el('span', { class: 'depth all', text: 'all' })
        : Dom.el('span', { class: 'depth', text: FocusDefaults.label(hops), attrs: { title: 'Hops shown around it' } }),
      button(+1, '+', 'More hops'),
    );
  }

  /**
   * Make one focus look deeper or shallower.
   *
   * @param {number} index Where its rule is in the recipe.
   * @param {FocusRule} rule The rule.
   * @param {number} by +1 or -1.
   */
  #step(index, rule, by) {
    const hops = FocusDefaults.step(rule.hops, by);
    this.#defaults.hops = hops;
    this.bus.execute(FocusCommand.change((r, i) => i === index, () => ({ hops })));
  }

  /**
   * Make every focus look one step deeper or shallower.
   *
   * @param {number} by +1 or -1.
   */
  #stepAll(by) {
    this.bus.execute(FocusCommand.change(() => true, (r) => ({ hops: FocusDefaults.step(r.hops, by) })));
  }

  /**
   * The switch for which way the focus follows relations; none is pressed
   * when the focused entities differ.
   *
   * @param {FocusRule[]} rules The focus rules.
   * @return {HTMLElement} The switch.
   */
  #direction(rules) {
    const now = FocusBar.#common(rules.map((r) => r.direction));
    const choose = (direction) => {
      this.#defaults.direction = direction;
      this.bus.execute(FocusCommand.change(() => true, () => ({ direction })));
    };
    const control = new IconSwitch('Which way to follow relations', FocusBar.DIRECTIONS, now ?? '', choose);
    control.element.classList.add('small');
    if (now === null) control.element.title = 'Mixed: the focused entities differ';
    return control.element;
  }

  /**
   * The list of which relations the focus follows; it says "mixed" when
   * the focused entities differ.
   *
   * @param {FocusRule[]} rules The focus rules.
   * @return {HTMLSelectElement} The list.
   */
  #relations(rules) {
    const graph = this.store.graph;
    const key = (relations) => (relations === null ? '' : relations.includes('*') ? '*' : relations.join('+'));
    const now = FocusBar.#common(rules.map((r) => key(r.relations)));
    const kinds = [...new Set(graph.relations.map((r) => r.kind))].sort();
    const options = [
      ['', 'Enabled relations'],
      ['*', 'Every relation'],
      ...kinds.map((k) => [k, graph.relationLabel(k)]),
    ];
    if (now !== null && !options.some(([v]) => v === now)) options.push([now, now.split('+').map((k) => graph.relationLabel(k)).join(' + ')]);
    if (now === null) options.unshift(['mixed', 'Mixed']);
    const select = Dom.el(
      'select',
      {
        class: 'focus-relations',
        attrs: { 'aria-label': 'Which relations to follow', title: 'Which relations to follow' },
        on: {
          change: () => {
            const v = select.value;
            const relations = v === '' ? null : v === '*' ? FocusRule.EVERY : v.split('+');
            this.#defaults.relations = relations;
            this.bus.execute(FocusCommand.change(() => true, () => ({ relations })));
          },
        },
      },
      ...options.map(([value, label]) => Dom.el('option', { value, text: label, disabled: value === 'mixed' })),
    );
    select.value = now ?? 'mixed';
    return select;
  }

  /**
   * The value every item shares.
   *
   * @param {string[]} values The values.
   * @return {?string} The value, or null when they differ.
   */
  static #common(values) {
    return values.every((v) => v === values[0]) ? values[0] : null;
  }
}
