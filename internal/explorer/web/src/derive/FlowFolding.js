/**
 * Collapses frames of a flowchart, loops, try blocks and handlers, into
 * boxes, so a long function can be read in outline first.
 *
 * A collapsed frame hides its steps but never a path: every way between
 * its steps and the rest of the chart leaves from, or leads to, the box
 * instead. What it hides that leaves the function, a return or a throw
 * nothing catches, is noted on the box, and its coverage is the coverage
 * of everything in it, so collapsing never hides untested code.
 */
export class FlowFolding {
  /** The kinds of box that are frames, and so can collapse. @type {string[]} */
  static FRAMES = Object.freeze(['loop-frame', 'try-frame', 'catch-frame']);

  /**
   * The frames of a chart, which can collapse.
   *
   * @param {{nodes: Array<{id: string, kind: string}>}} chart The flowchart.
   * @return {string[]} Their ids, outermost first.
   */
  static frames(chart) {
    return chart.nodes.filter((n) => FlowFolding.FRAMES.includes(n.kind)).map((n) => n.id);
  }

  /**
   * Collapse some frames of a chart.
   *
   * @param {{nodes: object[], edges: object[]}} chart The flowchart, from
   * Flowchart.
   * @param {Set<string>} collapsed The frames to collapse; one inside
   * another collapsed frame is hidden with it.
   * @param {?{steps: Map<string, string>, branches: Map<string, object>, untaken: Set<string>}} [coverage]
   * What the tests ran of the whole chart, from FlowCoverage, or null.
   * @return {{chart: {nodes: object[], edges: object[]}, coverage: ?{steps: Map<string, string>, branches: Map<string, object>, untaken: Set<string>}}}
   * The chart with each collapsed frame a box of kind "folded", which
   * keeps the frame's id, its kind as frame, its title as label, and says
   * how many steps it holds and whether any of them returns or throws out
   * of the function; and the coverage to go with it.
   */
  static fold(chart, collapsed, coverage = null) {
    const byId = new Map(chart.nodes.map((n) => [n.id, n]));
    // Each step stands for itself, or for the outermost collapsed frame
    // around it.
    const shown = new Map();
    for (const n of chart.nodes) {
      let at = n.id;
      for (let p = n; p; p = p.parent ? byId.get(p.parent) : null) if (collapsed.has(p.id)) at = p.id;
      shown.set(n.id, at);
    }
    const hidden = new Map();
    for (const n of chart.nodes) {
      const at = shown.get(n.id);
      if (at !== n.id) hidden.set(at, [...(hidden.get(at) ?? []), n]);
    }
    const nodes = [];
    for (const n of chart.nodes) {
      if (shown.get(n.id) !== n.id) continue;
      if (!collapsed.has(n.id) || !FlowFolding.FRAMES.includes(n.kind)) {
        nodes.push(n);
        continue;
      }
      nodes.push(FlowFolding.#box(n, hidden.get(n.id) ?? []));
    }
    const edges = [];
    const merged = new Map();
    for (const e of chart.edges) {
      const from = shown.get(e.from);
      const to = shown.get(e.to);
      if (from === to) continue; // inside one collapsed frame
      const key = `${from}>${to}>${e.label}`;
      if (merged.has(key)) {
        merged.get(key).push(e.id);
        continue;
      }
      merged.set(key, [e.id]);
      edges.push({ ...e, from, to });
    }
    return { chart: { nodes, edges }, coverage: coverage && FlowFolding.#coverage(nodes, hidden, edges, merged, coverage) };
  }

  /**
   * The box a collapsed frame becomes.
   *
   * @param {object} frame The frame.
   * @param {object[]} inside The steps it hides, frames among them.
   * @return {object} The box.
   */
  static #box(frame, inside) {
    const steps = inside.filter((n) => !FlowFolding.FRAMES.includes(n.kind) && n.kind !== 'next').length;
    const notes = [`${steps} step${steps === 1 ? '' : 's'}`];
    if (inside.some((n) => n.exits && n.kind === 'return')) notes.push('returns');
    if (inside.some((n) => n.exits && n.kind === 'throw')) notes.push('may throw');
    const spans = [frame, ...inside].filter((n) => n.lines).map((n) => n.lines);
    const lines = frame.lines ?? (spans.length ? [Math.min(...spans.map((l) => l[0])), Math.max(...spans.map((l) => l[1]))] : null);
    const title = frame.label || { 'loop-frame': 'loop', 'try-frame': 'try', 'catch-frame': 'catch' }[frame.kind];
    return { ...frame, kind: 'folded', frame: frame.kind, label: `${title}\n${notes.join(' · ')}`, lines, exits: false };
  }

  /**
   * The coverage of a chart with frames collapsed: a box ran when all it
   * holds ran, never when none of it did and in part otherwise; a way
   * standing for several was untaken when all of them were.
   *
   * @param {object[]} nodes The boxes shown.
   * @param {Map<string, object[]>} hidden What each collapsed frame holds.
   * @param {object[]} edges The ways shown.
   * @param {Map<string, string[]>} merged The ways each shown way stands
   * for, by its ends and label.
   * @param {{steps: Map<string, string>, branches: Map<string, object>, untaken: Set<string>}} coverage
   * The coverage of the whole chart.
   * @return {{steps: Map<string, string>, branches: Map<string, object>, untaken: Set<string>}}
   * The coverage of the collapsed one.
   */
  static #coverage(nodes, hidden, edges, merged, coverage) {
    const steps = new Map(coverage.steps);
    const branches = new Map(coverage.branches);
    for (const n of nodes) {
      if (n.kind !== 'folded') continue;
      branches.delete(n.id);
      const states = [n.id, ...(hidden.get(n.id) ?? []).map((h) => h.id)].map((id) => coverage.steps.get(id)).filter(Boolean);
      if (states.length === 0) continue;
      steps.set(n.id, states.every((s) => s === 'run') ? 'run' : states.every((s) => s === 'never') ? 'never' : 'partial');
    }
    const untaken = new Set();
    for (const e of edges) if (merged.get(`${e.from}>${e.to}>${e.label}`).every((id) => coverage.untaken.has(id))) untaken.add(e.id);
    return { steps, branches, untaken };
  }
}
