import { Connections } from './Connections.js';

/**
 * Works out what connects the selected boxes. One box: the lines to and from
 * it, and anything inside it. Two or more: for each pair the lines between
 * them if there are any, and otherwise the shortest chains of lines through
 * other boxes, followed in the lines' direction and, failing that, in either.
 * A line selected on its own lights up with the two boxes it joins.
 */
export class ConnectionFinder {
  /** The longest chain looked for, in lines. @type {number} */
  static MAX_HOPS = 6;

  /** The most chains kept for one pair. @type {number} */
  static MAX_PATHS = 12;

  /**
   * Find the connections of a selection.
   *
   * @param {View} view The picture.
   * @param {string[]} ids The selected ids; ids that are not in the view
   * are ignored.
   * @return {Connections} What to light up and how to describe it.
   */
  find(view, ids) {
    if (ids.length === 1) {
      const edge = view.edge(ids[0]);
      if (edge !== null) return new Connections([{ kind: 'neighbours', from: edge.from, to: edge.to, paths: [[edge]] }]);
    }
    const nodes = ids.map((id) => view.node(id)).filter((n) => n !== null);
    if (nodes.length === 0) return Connections.none();
    if (nodes.length === 1) return this.#around(view, nodes[0]);
    const links = [];
    let truncated = false;
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        const link = this.#between(view, nodes[i], nodes[j]);
        truncated ||= link.truncated;
        links.push(link.link);
      }
    return new Connections(links, truncated);
  }

  /**
   * A box and everything inside it.
   *
   * @param {ViewNode} node The box.
   * @return {Set<string>} The ids.
   */
  #region(node) {
    const ids = new Set();
    const add = (n) => {
      ids.add(n.id);
      n.children.forEach(add);
    };
    add(node);
    return ids;
  }

  /**
   * The lines that cross the border of a box.
   *
   * @param {View} view The picture.
   * @param {ViewNode} node The box.
   * @return {Connections} Those lines, each as a chain of one.
   */
  #around(view, node) {
    const region = this.#region(node);
    const paths = view.edges
      .filter((e) => region.has(e.from.id) !== region.has(e.to.id))
      .map((e) => [e]);
    return new Connections([{ kind: 'neighbours', from: node, to: null, paths }]);
  }

  /**
   * The connection between two boxes.
   *
   * @param {View} view The picture.
   * @param {ViewNode} a One box.
   * @param {ViewNode} b The other.
   * @return {{link: Link, truncated: boolean}} The link, and whether chains were left out.
   */
  #between(view, a, b) {
    const ra = this.#region(a);
    const rb = this.#region(b);
    const direct = view.edges.filter(
      (e) => (ra.has(e.from.id) && rb.has(e.to.id)) || (rb.has(e.from.id) && ra.has(e.to.id)),
    );
    if (direct.length > 0)
      return { link: { kind: 'direct', from: a, to: b, paths: direct.map((e) => [e]) }, truncated: false };
    const cap = ConnectionFinder.MAX_PATHS;
    const forward = this.#shortest(view, ra, rb, true);
    const back = this.#shortest(view, rb, ra, true);
    let paths = [...forward, ...back];
    let kind = 'indirect';
    if (paths.length === 0) {
      paths = this.#shortest(view, ra, rb, false);
      kind = 'shared';
    }
    if (paths.length === 0) return { link: { kind: 'none', from: a, to: b, paths: [] }, truncated: false };
    return {
      link: { kind, from: a, to: b, paths: paths.slice(0, cap) },
      truncated: paths.length > cap,
    };
  }

  /**
   * The shortest chains of lines from one region to another.
   *
   * @param {View} view The picture.
   * @param {Set<string>} from The ids the chains start in.
   * @param {Set<string>} to The ids they end in.
   * @param {boolean} directed Whether to follow lines only the way they point.
   * @return {ViewEdge[][]} Every shortest chain, up to a limit, or none.
   */
  #shortest(view, from, to, directed) {
    const steps = new Map(); // id -> [{edge, before}] on shortest chains
    const dist = new Map([...from].map((id) => [id, 0]));
    let frontier = [...from];
    let reached = [];
    for (let hop = 1; hop <= ConnectionFinder.MAX_HOPS && reached.length === 0; hop++) {
      const next = [];
      for (const id of frontier) {
        for (const e of view.edges) {
          let other = null;
          if (e.from.id === id) other = e.to.id;
          else if (!directed && e.to.id === id) other = e.from.id;
          if (other === null || from.has(other)) continue;
          if (dist.has(other) && dist.get(other) < hop) continue;
          if (!dist.has(other)) {
            dist.set(other, hop);
            next.push(other);
          }
          if (!steps.has(other)) steps.set(other, []);
          steps.get(other).push({ edge: e, before: id });
        }
      }
      reached = next.filter((id) => to.has(id));
      frontier = next;
    }
    const out = [];
    const walk = (id, tail) => {
      if (out.length >= ConnectionFinder.MAX_PATHS * 2) return;
      if (from.has(id)) {
        out.push(tail);
        return;
      }
      for (const s of steps.get(id) ?? []) walk(s.before, [s.edge, ...tail]);
    };
    reached.forEach((id) => walk(id, []));
    return out;
  }
}
