/**
 * Lays a coverage report over a flowchart: which steps the tests ran, all
 * or part of, and which never; which decisions saw only some of their
 * outcomes; and which ways between steps the tests certainly never took.
 *
 * A way is only called untaken when that is certain: when the step it
 * leads from, or the step it leads to, never ran. Which of several ways
 * into a step that did run was taken cannot be told from line counts, so
 * those are left alone rather than guessed.
 */
export class FlowCoverage {
  /**
   * Work out a flowchart's coverage.
   *
   * @param {{nodes: Array<{id: string, kind: string, lines: ?number[]}>, edges: Array<{id: string, from: string, to: string}>}} chart
   * The flowchart.
   * @param {Map<number, number>} runs How often each line holding code ran.
   * @param {Map<number, {total: number, taken: number}>} branches The
   * branch outcomes of each line that has them.
   * @return {{steps: Map<string, string>, branches: Map<string, {total: number, taken: number}>, untaken: Set<string>}}
   * Each step's coverage, "run", "partial" or "never", for steps with lines
   * of code; the outcomes of each decision that saw only some of them; and
   * the ways never taken.
   */
  static of(chart, runs, branches) {
    const steps = new Map();
    const decisions = new Map();
    for (const node of chart.nodes) {
      if (!node.lines) continue;
      const counts = [];
      let total = 0;
      let taken = 0;
      for (let line = node.lines[0]; line <= node.lines[1]; line++) {
        if (runs.has(line)) counts.push(runs.get(line));
        const b = branches.get(line);
        if (b) {
          total += b.total;
          taken += b.taken;
        }
      }
      if (counts.length > 0) {
        const ran = counts.filter((n) => n > 0).length;
        steps.set(node.id, ran === counts.length ? 'run' : ran === 0 ? 'never' : 'partial');
      }
      const deciding = node.kind === 'if' || node.kind === 'loop' || node.kind === 'switch';
      if (deciding && total > 0 && taken < total && steps.get(node.id) !== 'never') decisions.set(node.id, { total, taken });
    }
    const untaken = new Set();
    for (const e of chart.edges)
      if (steps.get(e.from) === 'never' || steps.get(e.to) === 'never') untaken.add(e.id);
    return { steps, branches: decisions, untaken };
  }
}
