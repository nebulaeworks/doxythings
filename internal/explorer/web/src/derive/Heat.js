/**
 * Measures how busy each box of a view is: how much leads into it (fan-in,
 * what depends on it) or out of it (fan-out, what it depends on), counting
 * the relations under the lines drawn. A box many others depend on is risky
 * to change; one that depends on many is fragile.
 */
export class Heat {
  /** The ways to measure: none, fan-in or fan-out. @type {string[]} */
  static MODES = ['none', 'in', 'out'];

  /**
   * Measure every box of a view.
   *
   * @param {View} view The view.
   * @param {string} mode "in" for fan-in, "out" for fan-out; anything else
   * measures nothing.
   * @return {{values: Map<string, number>, max: number}} The weight of the
   * lines into or out of each box that has any, and the largest.
   */
  static measure(view, mode) {
    const values = new Map();
    if (mode !== 'in' && mode !== 'out') return { values, max: 0 };
    for (const e of view.edges) {
      const id = mode === 'in' ? e.to.id : e.from.id;
      values.set(id, (values.get(id) ?? 0) + e.weight);
    }
    return { values, max: Math.max(0, ...values.values()) };
  }

  /**
   * The glow behind each box, deeper the busier it is.
   *
   * @param {View} view The view.
   * @param {string} mode "in", "out" or "none".
   * @return {Map<string, {colour: string, opacity: number}>} The glows, by id.
   */
  static glows(view, mode) {
    const { values, max } = Heat.measure(view, mode);
    const glows = new Map();
    for (const [id, v] of values)
      glows.set(id, { colour: '--heat', opacity: 0.12 + 0.6 * Math.sqrt(v / max) });
    return glows;
  }
}
