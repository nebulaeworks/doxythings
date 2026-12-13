/**
 * The measures of a function the explorer shows and glows by: its
 * complexity, its length, how much of it the tests ran, and how risky it is
 * to change. Functions the graph saw no body of measure nothing.
 */
export class Measures {
  /**
   * How complex a function is: one more than the decisions it makes.
   *
   * @param {Entity} entity The function.
   * @return {?number} Its cyclomatic complexity, or null without a body.
   */
  static complexity(entity) {
    return entity.metrics?.complexity ?? null;
  }

  /**
   * How long a function is, from its first line to its closing brace.
   *
   * @param {Entity} entity The function.
   * @return {?number} Its lines, or null without a body.
   */
  static size(entity) {
    const def = entity.def;
    if (!def) return null;
    return Math.max(1, (def.endLine || def.line) - def.line + 1);
  }

  /**
   * The share of a function's code the tests ran.
   *
   * @param {Entity} entity The function.
   * @return {?number} From 0 to 1, or null when no coverage report covers
   * it. A function never compiled into a test has no lines and counts as 0.
   */
  static covered(entity) {
    const c = entity.coverage;
    if (!c) return null;
    return c.lines === 0 ? 0 : c.covered / c.lines;
  }

  /**
   * How many of a function's lines the tests never ran.
   *
   * @param {Entity} entity The function.
   * @return {?number} The lines, or null when no coverage report covers it.
   */
  static untested(entity) {
    const c = entity.coverage;
    if (!c) return null;
    if (c.lines === 0) return entity.def ? Measures.size(entity) : 0;
    return c.lines - c.covered;
  }

  /**
   * How risky a function is to change: complex code the tests do not run.
   * This is the CRAP score, c² (1 - t)³ + c for complexity c and coverage
   * t: a simple or well-tested function scores about its complexity, a
   * complex untested one its square.
   *
   * @param {Entity} entity The function.
   * @return {?number} The score, or null without both a body and coverage.
   */
  static risk(entity) {
    const c = Measures.complexity(entity);
    const t = Measures.covered(entity);
    if (c === null || t === null) return null;
    return c * c * (1 - t) ** 3 + c;
  }

  /**
   * A function's measures in words, for the sidebar and the notes, such as
   * "complexity 12 · 40 lines · nesting 3".
   *
   * @param {Entity} entity The function.
   * @return {string} The words, or "" without a body.
   */
  static describe(entity) {
    if (!entity.metrics) return '';
    const parts = [`complexity ${entity.metrics.complexity}`, `${Measures.size(entity)} lines`];
    if (entity.metrics.depth > 1) parts.push(`nesting ${entity.metrics.depth}`);
    return parts.join(' · ');
  }

  /**
   * A function's coverage in words, such as "80% covered (12 of 15 lines) ·
   * called 4× · branches 3 of 4".
   *
   * @param {Entity} entity The function.
   * @return {string} The words, or "" when no coverage report covers it.
   */
  static describeCoverage(entity) {
    const c = entity.coverage;
    if (!c) return '';
    if (c.lines === 0) return 'never run: not compiled into any test';
    const parts = [`${Math.round((100 * c.covered) / c.lines)}% covered (${c.covered} of ${c.lines} lines)`];
    if (c.calls > 0) parts.push(`called ${c.calls}×`);
    if (c.branches > 0) parts.push(`branches ${c.branchesTaken} of ${c.branches}`);
    return parts.join(' · ');
  }
}
