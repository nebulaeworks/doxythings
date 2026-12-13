import { Measures } from './Measures.js';

/**
 * Reads a class's inside view for what a developer would want pointed out:
 * how its fields are used, members nothing uses, methods that could be
 * private, const or static, methods that are complex, untested or both,
 * and whether the class falls into groups of members that have nothing to
 * do with each other.
 *
 * Everything is worked out from the graph's lines, so it is a hint, not a
 * verdict: code the analysis cannot see, such as a call through a function
 * pointer, would not count.
 */
export class ClassAnalysis {
  /**
   * Something worth pointing out about a member. level is "warn" for what
   * probably wants changing and "info" for what may; short is the word or
   * two written on the member's box; text says it in full.
   *
   * @typedef {{id: string, level: string, short: string, text: string}} Finding
   */

  /** How many methods may change a field before it is pointed out. @type {number} */
  static MANY_WRITERS = 3;

  /** The complexity above which a method is pointed out, McCabe's usual limit. @type {number} */
  static COMPLEX = 10;

  /**
   * The risk above which a method is pointed out: the usual limit of the
   * CRAP score, which a method of complexity 5 passes with no tests at all.
   * @type {number}
   */
  static RISKY = 30;

  /** The graph. @type {Graph} */
  #graph;

  /**
   * Create an analysis.
   *
   * @param {Graph} graph The graph the classes come from.
   */
  constructor(graph) {
    this.#graph = graph;
  }

  /**
   * Whether an entity is a constructor or a destructor, which set a class up
   * and tear it down rather than do its work.
   *
   * @param {Entity} entity The member.
   * @return {boolean} True for either.
   */
  static isLifecycle(entity) {
    return entity.kind === 'constructor' || entity.kind === 'destructor';
  }

  /**
   * Whether a function is const: it says so, or its type ends in const.
   *
   * @param {Entity} entity The function.
   * @return {boolean} True when it promises not to change the object.
   */
  static isConst(entity) {
    return Boolean(entity.attrs.const) || /\)\s*const\b/.test(entity.sig);
  }

  /**
   * Analyse a class.
   *
   * @param {Entity} type The class.
   * @param {Entity[]} members Its own methods and fields, as the inside view
   * shows them.
   * @param {Set<string>} inherited The ids of the members it inherits, whose
   * writes count as changing the object too.
   * @return {{findings: Finding[], groups: Map<string, number>, groupCount: number, alone: number}}
   * The findings, member by member; which group each member that has lines
   * belongs to, when there is more than one group; how many groups there
   * are; and how many members have no line to another member at all.
   */
  analyse(type, members, inherited = new Set()) {
    const graph = this.#graph;
    const own = new Set(members.map((m) => m.id));
    const isField = (e) => graph.kindClass(e) === 'variable';
    const fields = members.filter(isField);
    const methods = members.filter((m) => !isField(m));
    const inside = (r) => own.has(r.from) && own.has(r.to) && r.from !== r.to;
    const fromOutside = (m) => graph.incoming(m).filter((r) => !own.has(r.from) && r.from !== type.id);
    const internalIn = (m) => graph.incoming(m).filter(inside);
    const findings = [];
    const add = (m, level, short, text) => findings.push({ id: m.id, level, short, text });

    for (const f of fields) {
      const readers = graph.incoming(f).filter((r) => r.kind !== 'writes');
      const writers = new Set(graph.incoming(f).filter((r) => r.kind === 'writes').map((r) => r.from));
      const writerEntities = [...writers].map((id) => graph.entity(id)).filter(Boolean);
      if (f.access === 'private' && readers.length === 0)
        add(f, 'warn', 'never read', `${f.name} is never read: it may be left over.`);
      if (writerEntities.length > 0 && writerEntities.every((w) => ClassAnalysis.isLifecycle(w) && own.has(w.id)) && !f.attrs.const)
        add(f, 'info', 'set once', `${f.name} is only set by constructors: it could be const, unless the class must stay assignable.`);
      const changers = writerEntities.filter((w) => !ClassAnalysis.isLifecycle(w));
      if (changers.length >= ClassAnalysis.MANY_WRITERS)
        add(f, 'info', `${changers.length} writers`, `${f.name} is changed by ${changers.length} functions: much of the class's changing state is here.`);
    }

    const writes = (m) => graph.outgoing(m).some((r) => r.kind === 'writes' && (own.has(r.to) || inherited.has(r.to)));
    const changing = new Set(methods.filter(writes).map((m) => m.id));
    // A method that calls one that changes the object changes it too.
    for (let grew = true; grew; ) {
      grew = false;
      for (const m of methods) {
        if (changing.has(m.id)) continue;
        if (graph.outgoing(m).some((r) => r.kind === 'calls' && changing.has(r.to))) {
          changing.add(m.id);
          grew = true;
        }
      }
    }
    // Calls in a template's body are often left unresolved, so what its
    // methods touch is not known well enough to suggest const or static.
    const template = Boolean(type.attrs.template) || type.kind.includes('template');
    const hasConstTwin = (m) => methods.some((o) => o !== m && o.name === m.name && ClassAnalysis.isConst(o));
    const touches = (m) =>
      graph.outgoing(m).some((r) => (own.has(r.to) || inherited.has(r.to)) && r.to !== m.id);

    for (const m of methods) {
      if (ClassAnalysis.isLifecycle(m) || m.name.startsWith('operator')) continue;
      const outsideUsers = fromOutside(m);
      const insideUsers = new Set(internalIn(m).map((r) => r.from));
      if (m.access === 'private' && outsideUsers.length === 0 && insideUsers.size === 0)
        add(m, 'warn', 'unused', `${m.name} is never used: it may be left over.`);
      else if (m.access === 'private' && outsideUsers.length === 0 && insideUsers.size === 1)
        add(m, 'info', 'one caller', `${m.name} is used only by ${graph.entity([...insideUsers][0]).name}: it could be folded into it.`);
      else if (m.access === 'public' && outsideUsers.length === 0 && insideUsers.size > 0 && !m.attrs.virtual)
        add(m, 'info', 'private?', `${m.name} is public but only used inside the class: it could be private.`);
      if (m.attrs.static || template) continue;
      if (!touches(m))
        add(m, 'info', 'static?', `${m.name} uses nothing of the object: it could be static, or a free function.`);
      else if (!changing.has(m.id) && !ClassAnalysis.isConst(m) && !hasConstTwin(m))
        add(m, 'info', 'const?', `${m.name} changes no field: it could be const.`);
    }

    for (const m of methods) {
      const complexity = Measures.complexity(m);
      const covered = Measures.covered(m);
      const risk = Measures.risk(m);
      if (covered === 0)
        add(m, 'warn', 'untested', m.coverage.lines === 0 ? `${m.name} is never compiled into a test.` : `The tests never run ${m.name}.`);
      else if (risk !== null && risk > ClassAnalysis.RISKY)
        add(m, 'warn', 'risky', `${m.name} is complex (${complexity}) and the tests run ${Math.round(covered * 100)}% of it: risky to change.`);
      if (complexity !== null && complexity > ClassAnalysis.COMPLEX)
        add(
          m,
          complexity > 2 * ClassAnalysis.COMPLEX ? 'warn' : 'info',
          `complex (${complexity})`,
          `${m.name} makes ${complexity - 1} decisions: hard to follow and to test fully; it may want splitting.`,
        );
    }

    const { groups, count, alone } = this.#groups(members.filter((m) => !ClassAnalysis.isLifecycle(m)), inside);
    return { findings, groups: count > 1 ? groups : new Map(), groupCount: count, alone };
  }

  /**
   * Split the members into groups that have no line between them, leaving
   * out constructors and destructors, which touch everything.
   *
   * @param {Entity[]} members The members to group.
   * @param {function(Relation): boolean} inside Whether a relation joins two
   * members of the class.
   * @return {{groups: Map<string, number>, count: number, alone: number}}
   * The group of each member that has lines, how many groups there are, and
   * how many members have no line to another.
   */
  #groups(members, inside) {
    const ids = new Set(members.map((m) => m.id));
    const next = new Map(members.map((m) => [m.id, new Set()]));
    for (const m of members)
      for (const r of this.#graph.outgoing(m))
        if (inside(r) && ids.has(r.to)) {
          next.get(m.id).add(r.to);
          next.get(r.to).add(m.id);
        }
    const groups = new Map();
    let count = 0;
    let alone = 0;
    for (const m of members) {
      if (groups.has(m.id)) continue;
      if (next.get(m.id).size === 0) {
        alone += 1;
        continue;
      }
      const stack = [m.id];
      groups.set(m.id, count);
      while (stack.length > 0)
        for (const n of next.get(stack.pop()))
          if (!groups.has(n)) {
            groups.set(n, count);
            stack.push(n);
          }
      count += 1;
    }
    return { groups, count, alone };
  }
}
