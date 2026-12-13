import { CERTAINTY_ORDER } from '../model/Relation.js';
import { View } from './View.js';
import { ViewEdge } from './ViewEdge.js';
import { ViewNode } from './ViewNode.js';

/**
 * Builds the inside view of a class: its methods and fields as boxes in a
 * frame named after the class, with the calls, reads, writes and any other
 * relations between them. Every relation kind is drawn, whatever the main
 * view's filter says: inside one class there are few lines, and calls, reads
 * and writes are the point. Lines to anything outside the class are not drawn; each member
 * counts them instead. With inherited members shown, each base class the
 * class inherits from, directly or not, gets a frame of its own holding the
 * members a derived class can use, joined to the class by its inherits line.
 * With neighbours shown, what lies outside and is joined to the members is
 * drawn too, as closed boxes around the class.
 *
 * The main view leaves out lines between members of one class; this is
 * where they are shown.
 */
export class InsideViewBuilder {
  /** The graph. @type {Graph} */
  #graph;

  /** The classes with lines between their own members, built on first use. @type {?Set<string>} */
  #busy = null;

  /**
   * Create a builder.
   *
   * @param {Graph} graph The graph the classes come from.
   */
  constructor(graph) {
    this.#graph = graph;
  }

  /**
   * Whether an entity is a member that the inside view draws: a function or
   * a variable, as opposed to a type nested in the class.
   *
   * @param {Entity} entity The entity.
   * @return {boolean} True for a callable or a variable.
   */
  #isMember(entity) {
    const kindClass = this.#graph.kindClass(entity);
    return kindClass === 'callable' || kindClass === 'variable';
  }

  /**
   * The members of a class, in the order the inside view lists them:
   * public, protected and private functions, then the fields.
   *
   * @param {Entity} type The class.
   * @return {Entity[]} The members.
   */
  members(type) {
    const rank = { public: 0, protected: 1, private: 2 };
    const order = (e) =>
      (this.#graph.kindClass(e) === 'variable' ? 3 : 0) + (rank[e.access] ?? 0) / 10;
    return this.#graph
      .childrenOf(type)
      .filter((c) => this.#isMember(c))
      .sort((a, b) => order(a) - order(b));
  }

  /**
   * Whether an entity has an inside view: it is a type with members.
   *
   * @param {Entity} entity The entity.
   * @return {boolean} True when there is something to show inside it.
   */
  available(entity) {
    return this.#graph.kindClass(entity) === 'type' && this.members(entity).length > 0;
  }

  /**
   * Whether a class has lines between its own members, which the main view
   * does not draw.
   *
   * @param {Entity} entity The class.
   * @return {boolean} True when its inside view has lines.
   */
  hasLines(entity) {
    if (this.#busy === null) {
      this.#busy = new Set();
      const graph = this.#graph;
      for (const r of graph.relations) {
        const a = graph.entity(r.from);
        const b = graph.entity(r.to);
        if (a === null || b === null || a.parent === null || a.parent !== b.parent) continue;
        const parent = graph.entity(a.parent);
        if (graph.kindClass(parent) === 'type' && this.#isMember(a) && this.#isMember(b))
          this.#busy.add(parent.id);
      }
    }
    return this.#busy.has(entity.id);
  }

  /**
   * The classes a class inherits from, nearest first, each once.
   *
   * @param {Entity} type The class.
   * @return {Entity[]} Its base classes, theirs, and so on.
   */
  bases(type) {
    const graph = this.#graph;
    const seen = new Set([type.id]);
    const out = [];
    const queue = [type];
    while (queue.length > 0) {
      for (const r of graph.outgoing(queue.shift())) {
        if (r.kind !== 'inherits' || seen.has(r.to)) continue;
        const base = graph.entity(r.to);
        if (base === null) continue;
        seen.add(base.id);
        out.push(base);
        queue.push(base);
      }
    }
    return out;
  }

  /**
   * Whether an entity is one of the view's classes or a member of one, drawn
   * or not, such as a generated member that is hidden. Lines to those are
   * not lines to the outside.
   *
   * @param {string} id The entity's id.
   * @param {Set<string>} frames The ids of the view's classes.
   * @return {boolean} True for a class of the view or anything in one.
   */
  #inFrames(id, frames) {
    const e = this.#graph.entity(id);
    return e !== null && (frames.has(e.id) || (e.parent !== null && frames.has(e.parent)));
  }

  /**
   * The box a line to the outside goes to when neighbours are shown: a
   * member of another class goes to that class, anything else to itself.
   *
   * @param {Entity} entity The other end of the line.
   * @return {Entity} The entity its box stands for.
   */
  #neighbour(entity) {
    const parent = this.#graph.parentOf(entity);
    return parent !== null && this.#graph.kindClass(parent) === 'type' ? parent : entity;
  }

  /**
   * Build the inside view of a class.
   *
   * @param {Entity} type The class.
   * @param {RecipeSettings} settings Which certainty levels to draw and
   * whether generated entities are shown, as members, neighbours or in the
   * counts.
   * @param {{inherited: ?boolean, neighbours: ?boolean, hidden: ?Set<string>}} [options]
   * inherited: show the members of base classes; neighbours: draw what is
   * outside the class and joined to its members, a class for a member of
   * one; hidden: relation kinds to leave out, which then count nowhere.
   * @return {{view: View, outside: Map<string, {in: number, out: number}>, kinds: Set<string>, members: Entity[], inherited: Set<string>}}
   * The view; for each member how many lines it has to and from entities
   * outside the classes shown; every relation kind the view would draw with
   * none hidden; the class's own members; and the ids of the inherited
   * members shown.
   */
  build(type, settings, options = {}) {
    const graph = this.#graph;
    const hidden = options.hidden ?? new Set();
    const shown = (e) => settings.showGenerated || !e.tags.includes('generated');
    const nodes = new Map();
    const frame = (entity, members) => {
      const node = new ViewNode(entity, null, 'type');
      nodes.set(entity.id, node);
      for (const m of members.filter(shown)) {
        const child = new ViewNode(m, node, graph.kindClass(m));
        node.children.push(child);
        nodes.set(m.id, child);
      }
      return node;
    };
    const members = this.members(type).filter(shown);
    const roots = [frame(type, members)];
    const inherited = new Set();
    if (options.inherited) {
      for (const base of this.bases(type)) {
        const node = frame(base, this.members(base).filter((m) => m.access !== 'private'));
        roots.push(node);
        for (const c of node.children) inherited.add(c.id);
      }
    }
    const frames = new Set(roots.map((r) => r.id));
    const certainty = new Set(settings.certainty);
    const kinds = new Set();
    const counts = (r) => {
      if (!certainty.has(r.certainty)) return false;
      kinds.add(r.kind);
      return !hidden.has(r.kind);
    };
    const merged = new Map();
    const line = (from, to, r) => {
      const key = ViewEdge.key(from.id, to.id, r.kind);
      if (!merged.has(key)) merged.set(key, new ViewEdge(from, to, r.kind, graph.relationCategory(r.kind)));
      merged.get(key).add(r, CERTAINTY_ORDER);
    };
    const outsiders = new Map();
    const outsider = (id) => {
      const entity = this.#neighbour(graph.entity(id));
      if (frames.has(entity.id)) return null;
      if (!outsiders.has(entity.id)) {
        const node = new ViewNode(entity, null, graph.kindClass(entity));
        outsiders.set(entity.id, node);
      }
      return outsiders.get(entity.id);
    };
    const outside = new Map();
    for (const node of [...nodes.values()]) {
      if (node.parent === null) continue;
      const tally = { in: 0, out: 0 };
      for (const r of graph.outgoing(node.entity)) {
        if (!counts(r)) continue;
        const to = nodes.get(r.to);
        if (to === undefined || to.parent === null) {
          if (this.#inFrames(r.to, frames) || !shown(graph.entity(r.to))) continue;
          tally.out += 1;
          const box = options.neighbours ? outsider(r.to) : null;
          if (box !== null) line(node, box, r);
          continue;
        }
        if (to !== node) line(node, to, r);
      }
      for (const r of graph.incoming(node.entity)) {
        if (!counts(r)) continue;
        const from = nodes.get(r.from);
        if ((from !== undefined && from.parent !== null) || this.#inFrames(r.from, frames)) continue;
        if (!shown(graph.entity(r.from))) continue;
        tally.in += 1;
        const box = options.neighbours ? outsider(r.from) : null;
        if (box !== null) line(box, node, r);
      }
      outside.set(node.id, tally);
    }
    for (const frameNode of roots) {
      for (const r of graph.outgoing(frameNode.entity)) {
        const base = nodes.get(r.to);
        if (r.kind !== 'inherits' || base === undefined || base.parent !== null || !counts(r)) continue;
        line(frameNode, base, r);
      }
    }
    for (const [id, node] of outsiders) nodes.set(id, node);
    const view = new View([...roots, ...outsiders.values()], nodes, [...merged.values()], [], false);
    return { view, outside, kinds, members, inherited };
  }
}
