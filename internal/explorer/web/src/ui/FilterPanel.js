import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { IconSwitch } from './IconSwitch.js';
import { RelationSwatch } from './RelationSwatch.js';
import { SettingsCommand } from '../state/SettingsCommand.js';
import { RecipeSettings } from '../recipe/RecipeSettings.js';
import { RelationStyle } from '../render/RelationStyle.js';
import { CERTAINTY_ORDER } from '../model/Relation.js';

/**
 * The filters over the whole picture, in a band under the toolbar: which
 * relation kinds are drawn, which members show, how certain and how heavy a
 * line must be, and whether generated entities appear. Each relation kind is listed with its line, so
 * the list is also the key to the lines; hovering one says what it means.
 *
 * The filters travel with the view's link but are not steps of its recipe:
 * changing one does not add a rule. The band also holds what the boxes glow
 * by, which is the reader's own and stays out of the link.
 */
export class FilterPanel extends Component {
  /**
   * The choices of what the boxes glow by, with their icons.
   * @type {Array<{id: string, label: string, icon: string}>}
   */
  static GLOWS = [
    { id: 'none', label: 'No glow', icon: 'heat-none' },
    { id: 'in', label: 'Fan-in: the more that depends on a box, the deeper it glows', icon: 'fan-in' },
    { id: 'out', label: 'Fan-out: the more a box depends on, the deeper it glows', icon: 'fan-out' },
    { id: 'complexity', label: 'Complexity: the more decisions its most complex function makes, the deeper it glows', icon: 'complexity' },
    { id: 'size', label: 'Size: the more lines its functions have, the deeper it glows', icon: 'size' },
    { id: 'untested', label: 'Untested: the more lines of it the tests never ran, the deeper it glows', icon: 'untested' },
    { id: 'risk', label: 'Risk: complex code the tests do not run glows deepest', icon: 'risk' },
  ];

  /**
   * What the boxes glow by, when the canvas can show it: the choice, the
   * choices available, and how to make one.
   * @type {?{heat: string, heats: string[], setHeat: function(string): void}}
   */
  #glow;

  /**
   * Create the band.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {?{heat: string, heats: string[], setHeat: function(string): void}} [glow]
   * What the boxes glow by, such as the canvas; null leaves the choice out.
   */
  constructor(root, store, bus, glow = null) {
    super(root, store, bus);
    this.#glow = glow;
  }

  /** What each relation kind's line means, for the kinds UML has words for. @type {Object<string, string>} */
  static MEANING = Object.freeze({
    inherits: 'A inherits from B. UML generalisation: the hollow triangle is at B.',
    instantiates: 'A instantiates the template B.',
    'uses-type': 'A uses the type B, in a signature or a body. A UML dependency.',
    includes: 'The file A includes the file B.',
    calls: 'A calls the function B.',
    throws: 'A throws an exception of type B.',
    reads: 'A reads the variable B.',
    writes: 'A writes the variable B.',
    owns: 'A owns a B by value: when A goes, so does B. UML composition: the filled diamond is at A.',
    borrows: 'A refers to a B it does not own. UML aggregation: the hollow diamond is at A.',
    creates: 'A creates a B.',
    transfers: 'A hands over ownership of a B.',
  });

  /**
   * Redraw when the recipe's settings change.
   *
   * @param {{recipe?: boolean}} change What changed.
   */
  update(change) {
    if (change.recipe) this.render();
  }

  /**
   * Whether any filter differs from its default.
   *
   * @param {RecipeSettings} settings The settings.
   * @return {boolean} True when the filters have been changed.
   */
  static changed(settings) {
    const defaults = new RecipeSettings().toJSON();
    const sorted = (v) => (Array.isArray(v) ? [...v].sort().join() : v);
    return Object.entries(settings.toJSON()).some(([k, v]) => sorted(v) !== sorted(defaults[k]));
  }

  /**
   * Draw the filters.
   */
  render() {
    Dom.clear(this.root);
    const graph = this.store.graph;
    const settings = this.store.recipe.settings;
    const present = new Set(graph.relations.map((r) => r.kind));
    const kinds = [
      ...RelationStyle.kinds.filter((k) => present.has(k)),
      ...[...present].filter((k) => !RelationStyle.kinds.includes(k)).sort(),
    ];
    const byCategory = new Map();
    for (const kind of kinds) {
      const category = graph.relationCategory(kind);
      if (!byCategory.has(category)) byCategory.set(category, []);
      byCategory.get(category).push(kind);
    }
    const set = (patch) => this.bus.execute(new SettingsCommand(patch));
    const toggle = (list, value, on) =>
      on ? [...new Set([...list, value])] : list.filter((x) => x !== value);
    const generated = graph.entities.some((e) => e.tags.includes('generated'));
    Dom.append(
      this.root,
      Dom.el(
        'div',
        { class: 'filter-groups' },
        ...[...byCategory].map(([category, list], i) =>
          this.#group(
            i === 0 ? `Lines: ${category}` : category,
            list.map((k) =>
              this.#check(
                graph.relationLabel(k),
                settings.relations.includes(k),
                (on) => set({ relations: toggle(settings.relations, k, on) }),
                RelationSwatch.of(graph, k),
                FilterPanel.MEANING[k] ?? `A ${graph.relationLabel(k)} B.`,
              ),
            ),
          ),
        ),
        graph.entities.some((e) => e.access)
          ? this.#group(
              'Members',
              ['public', 'protected', 'private'].map((level) =>
                this.#check(level, settings.access.includes(level), (on) =>
                  set({ access: toggle(settings.access, level, on) }),
                ),
              ),
              'divided',
            )
          : null,
        this.#group(
          'Certainty',
          CERTAINTY_ORDER.map((c) =>
            this.#check(c, settings.certainty.includes(c), (on) =>
              set({ certainty: toggle(settings.certainty, c, on) }),
            ),
          ),
          'divided',
        ),
        this.#group(
          'Other',
          [
            generated
              ? this.#check(
                  'Generated entities',
                  settings.showGenerated,
                  (on) => set({ showGenerated: on }),
                  null,
                  'Entities named by macros, such as test cases',
                )
              : null,
            Dom.el(
              'label',
              {
                class: 'check',
                attrs: { title: 'A line between closed boxes weighs as many relations as it stands for' },
              },
              'Min. line weight ',
              Dom.el('input', {
                type: 'number',
                min: 1,
                value: settings.minWeight,
                on: { change: (e) => set({ minWeight: Math.max(1, Number(e.target.value) || 1) }) },
              }),
            ),
          ],
          'divided',
        ),
        this.#glow === null
          ? null
          : this.#group(
              'Glow',
              [
                new IconSwitch(
                  'What the boxes glow by',
                  FilterPanel.GLOWS.filter((g) => this.#glow.heats.includes(g.id)),
                  this.#glow.heat,
                  (id) => this.#glow.setHeat(id),
                ).element,
              ],
              'divided',
            ),
        Dom.el(
          'div',
          { class: 'filter-end' },
          Dom.el('button', {
            text: 'Defaults',
            disabled: !FilterPanel.changed(settings),
            attrs: { title: 'Put every filter back to how it starts' },
            on: { click: () => set(new RecipeSettings().toJSON()) },
          }),
        ),
      ),
    );
  }

  /**
   * A group of the band: a heading over its controls, which run down two rows
   * and then across.
   *
   * @param {string} title The heading.
   * @param {Array<?HTMLElement>} controls The controls; null is skipped.
   * @param {string} [extra] More class names, such as "divided" for a line
   * before the group.
   * @return {HTMLElement} The group.
   */
  #group(title, controls, extra = '') {
    return Dom.el(
      'div',
      { class: `filter-group ${extra}`.trim(), attrs: { role: 'group', 'aria-label': title } },
      Dom.el('span', { class: 'filter-title', text: title }),
      Dom.el('div', { class: 'filter-items' }, ...controls),
    );
  }

  /**
   * A labelled tick box.
   *
   * @param {string} label The label.
   * @param {boolean} checked Whether it is ticked.
   * @param {function(boolean): void} onChange Told the new state.
   * @param {?Element} [swatch] Drawn after the label.
   * @param {string} [hint] Shown on hover.
   * @return {HTMLElement} The box and its label.
   */
  #check(label, checked, onChange, swatch = null, hint = '') {
    return Dom.el(
      'label',
      { class: 'check', attrs: hint ? { title: hint } : {} },
      Dom.el('input', { type: 'checkbox', checked, on: { change: (e) => onChange(e.target.checked) } }),
      label,
      swatch,
    );
  }
}
