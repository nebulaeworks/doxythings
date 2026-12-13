import { Measures } from './Measures.js';

/**
 * Measures each box of a view, so the boxes can glow by it: how much leads
 * into it (fan-in, what depends on it) or out of it (fan-out, what it
 * depends on), counting the relations under the lines drawn; or what its
 * functions are like: how complex, how long, how much of them the tests
 * never ran, and how risky they are to change. A box measures the functions
 * in it: its own entity, and everything inside it. A namespace is measured
 * only when it is drawn closed, with no boxes inside it.
 */
export class Heat {
  /**
   * The ways to measure: none, fan-in, fan-out, complexity, size,
   * untested lines and risk.
   * @type {string[]}
   */
  static MODES = ['none', 'in', 'out', 'complexity', 'size', 'untested', 'risk'];

  /** The modes that need a coverage report. @type {string[]} */
  static COVERAGE_MODES = ['untested', 'risk'];

  /**
   * How each function measure is gathered over a box, and the least value
   * worth a glow: a function with no decisions is not complex.
   * @type {Object<string, {of: function(Entity): ?number, sum: boolean, least: number}>}
   */
  static #FUNCTION_MODES = {
    complexity: { of: Measures.complexity, sum: false, least: 2 },
    size: { of: Measures.size, sum: true, least: 1 },
    untested: { of: Measures.untested, sum: true, least: 1 },
    risk: { of: Measures.risk, sum: false, least: 2 },
  };

  /**
   * The modes a graph can be measured by: those needing coverage only when
   * it has some.
   *
   * @param {Graph} graph The graph.
   * @return {string[]} The modes.
   */
  static available(graph) {
    return Heat.MODES.filter((m) => graph.hasCoverage || !Heat.COVERAGE_MODES.includes(m));
  }

  /**
   * Measure every box of a view.
   *
   * @param {View} view The view.
   * @param {string} mode One of MODES; "none", or anything else, measures
   * nothing.
   * @param {?Graph} [graph] The graph, for what is inside each box; the
   * function measures need it.
   * @return {{values: Map<string, number>, max: number}} The measure of each
   * box that has one worth showing, and the largest.
   */
  static measure(view, mode, graph = null) {
    const values = new Map();
    if (mode === 'in' || mode === 'out') {
      for (const e of view.edges) {
        const id = mode === 'in' ? e.to.id : e.from.id;
        values.set(id, (values.get(id) ?? 0) + e.weight);
      }
    }
    const fn = Heat.#FUNCTION_MODES[mode];
    if (fn && graph) {
      for (const node of view.nodes.values()) {
        // A namespace with boxes drawn inside it leaves the measuring to them.
        const closed = node.kindClass === 'scope' && node.children.length === 0;
        if (node.kindClass !== 'type' && node.kindClass !== 'callable' && !closed) continue;
        const v = Heat.#gather(graph, node.entity, fn);
        if (v !== null && v >= fn.least) values.set(node.id, v);
      }
    }
    return { values, max: Math.max(0, ...values.values()) };
  }

  /**
   * Gather a function measure over an entity and everything inside it.
   *
   * @param {Graph} graph The graph.
   * @param {Entity} entity The entity.
   * @param {{of: function(Entity): ?number, sum: boolean}} fn The measure.
   * @return {?number} The total or the largest, or null when nothing in it
   * has the measure.
   */
  static #gather(graph, entity, fn) {
    let out = null;
    for (const e of [entity, ...graph.descendantsOf(entity)]) {
      const v = fn.of(e);
      if (v === null) continue;
      out = out === null ? v : fn.sum ? out + v : Math.max(out, v);
    }
    return out === null ? null : Math.round(out);
  }

  /**
   * The glow behind each box, deeper the higher its measure.
   *
   * @param {View} view The view.
   * @param {string} mode One of MODES.
   * @param {?Graph} [graph] The graph, for the function measures.
   * @return {Map<string, {colour: string, opacity: number}>} The glows, by id.
   */
  static glows(view, mode, graph = null) {
    const { values, max } = Heat.measure(view, mode, graph);
    const colour = Heat.COVERAGE_MODES.includes(mode) ? '--heat-warn' : '--heat';
    const glows = new Map();
    for (const [id, v] of values) glows.set(id, { colour, opacity: 0.12 + 0.6 * Math.sqrt(v / max) });
    return glows;
  }

  /**
   * What a mode's glow means, for the status line, such as "deeper is more
   * complex".
   *
   * @param {string} mode One of MODES.
   * @return {string} The words, or "" for none.
   */
  static meaning(mode) {
    return (
      {
        in: 'deeper is more depended on',
        out: 'deeper is more dependent',
        complexity: 'deeper is more complex (its most complex function)',
        size: 'deeper is longer (lines of its functions)',
        untested: 'deeper has more lines the tests never ran',
        risk: 'deeper is riskier to change: complex code the tests do not run',
      }[mode] ?? ''
    );
  }
}
