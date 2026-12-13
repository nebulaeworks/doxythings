/**
 * Finds the dependency cycles in a view: sets of boxes that each reach all
 * the others along the lines drawn, such as two namespaces that use each
 * other. A cycle ties its boxes together, so none can be changed, built or
 * understood alone.
 */
export class Cycles {
  /**
   * A cycle: the boxes in it and the lines that run between them.
   *
   * @typedef {{nodeIds: Set<string>, edgeIds: Set<string>}} Cycle
   */

  /**
   * Find the cycles in a view, largest first. Each is a strongly connected
   * group of boxes, found with Tarjan's algorithm.
   *
   * @param {View} view The view.
   * @return {Cycle[]} The cycles, each with two boxes or more.
   */
  static find(view) {
    const next = new Map();
    for (const e of view.edges) {
      if (e.from === e.to) continue;
      if (!next.has(e.from.id)) next.set(e.from.id, new Set());
      next.get(e.from.id).add(e.to.id);
    }
    const index = new Map();
    const low = new Map();
    const stack = [];
    const onStack = new Set();
    const found = [];
    let counter = 0;
    // Iterative, so a long chain of boxes cannot overflow the call stack.
    for (const start of next.keys()) {
      if (index.has(start)) continue;
      const work = [[start, [...(next.get(start) ?? [])], 0]];
      index.set(start, counter);
      low.set(start, counter++);
      stack.push(start);
      onStack.add(start);
      while (work.length > 0) {
        const frame = work[work.length - 1];
        const [v, children] = frame;
        if (frame[2] < children.length) {
          const w = children[frame[2]++];
          if (!index.has(w)) {
            index.set(w, counter);
            low.set(w, counter++);
            stack.push(w);
            onStack.add(w);
            work.push([w, [...(next.get(w) ?? [])], 0]);
          } else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
          continue;
        }
        work.pop();
        if (work.length > 0) {
          const parent = work[work.length - 1][0];
          low.set(parent, Math.min(low.get(parent), low.get(v)));
        }
        if (low.get(v) !== index.get(v)) continue;
        const group = new Set();
        let w;
        do {
          w = stack.pop();
          onStack.delete(w);
          group.add(w);
        } while (w !== v);
        if (group.size > 1) found.push(group);
      }
    }
    return found
      .map((nodeIds) => ({
        nodeIds,
        edgeIds: new Set(view.edges.filter((e) => nodeIds.has(e.from.id) && nodeIds.has(e.to.id)).map((e) => e.id)),
      }))
      .sort((a, b) => b.nodeIds.size - a.nodeIds.size);
  }
}
