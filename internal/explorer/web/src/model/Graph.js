import { Entity } from './Entity.js';
import { Relation } from './Relation.js';

/**
 * A codebase as entities and the relations between them. Containment is the
 * hierarchy of entities; every other link is a typed relation. The graph is
 * read-only once built.
 */
export class Graph {
  /** The source language, such as "c++". @type {string} */
  language;

  /** The string that joins the parts of a qualified name. @type {string} */
  separator;

  /** Every entity, ordered by qualified name. @type {Entity[]} */
  entities;

  /** The entities with no parent. @type {Entity[]} */
  roots;

  /** Every relation. @type {Relation[]} */
  relations;

  /** Describes each entity kind: its core class and label. @type {Object<string, {class: string, label: string}>} */
  entityKinds;

  /** Describes each relation kind: its category and label. @type {Object<string, {category: string, label: string}>} */
  relationKinds;

  /**
   * The units that could not be read when the graph was built, each with
   * its file and the compiler's message. Any means the graph is incomplete.
   * @type {Array<{file: string, message: string}>}
   */
  problems;

  /** Whether a test coverage report was attached. @type {boolean} */
  hasCoverage;

  /** Each covered file's lines that hold code, as [line, times run] pairs. @type {Map<string, Array<number[]>>} */
  #coverageLines;

  /** Each covered file's lines with branches, as [line, outcomes, happened] triples. @type {Map<string, Array<number[]>>} */
  #coverageBranches;

  /** The entities by id. @type {Map<string, Entity>} */
  #byId = new Map();

  /** Each entity's children, by the parent's id. @type {Map<string, Entity[]>} */
  #children = new Map();

  /** Each entity's outgoing relations, by id. @type {Map<string, Relation[]>} */
  #outgoing = new Map();

  /** Each entity's incoming relations, by id. @type {Map<string, Relation[]>} */
  #incoming = new Map();

  /**
   * Build a graph from the contents of a graph file. Use GraphLoader to
   * read and check a file.
   *
   * @param {object} data The parsed graph file.
   */
  constructor(data) {
    this.language = data.language;
    this.separator = data.scopeSeparator;
    this.entityKinds = data.entityKinds ?? {};
    this.relationKinds = data.relationKinds ?? {};
    this.problems = data.inputs?.problems ?? [];
    this.#coverageLines = new Map(Object.entries(data.coverage?.lines ?? {}));
    this.#coverageBranches = new Map(Object.entries(data.coverage?.branches ?? {}));
    this.hasCoverage = this.#coverageLines.size > 0;
    this.entities = data.entities
      .map((e) => new Entity(e))
      .sort((a, b) => a.qname.localeCompare(b.qname));
    this.roots = [];
    for (const e of this.entities) {
      this.#byId.set(e.id, e);
      this.#children.set(e.id, []);
    }
    for (const e of this.entities) {
      if (e.isRoot) this.roots.push(e);
      else this.#children.get(e.parent).push(e);
    }
    this.relations = data.relations.map((r) => new Relation(r));
    for (const r of this.relations) {
      this.#push(this.#outgoing, r.from, r);
      this.#push(this.#incoming, r.to, r);
    }
  }

  /**
   * How often the tests ran each line of a file that holds code.
   *
   * @param {string} file The file, as entities' locations name it.
   * @return {Map<number, number>} Times run by line; empty when the file
   * has no coverage.
   */
  coverageOf(file) {
    return new Map(this.#coverageLines.get(file) ?? []);
  }

  /**
   * The branches of a file's lines, and how many of their outcomes the
   * tests saw happen.
   *
   * @param {string} file The file, as entities' locations name it.
   * @return {Map<number, {total: number, taken: number}>} Branches by line;
   * empty when the file has no branch coverage.
   */
  branchesOf(file) {
    return new Map((this.#coverageBranches.get(file) ?? []).map(([line, total, taken]) => [line, { total, taken }]));
  }

  /**
   * Add a relation to an index.
   *
   * @param {Map<string, Relation[]>} index The index.
   * @param {string} id The entity id to file it under.
   * @param {Relation} relation The relation.
   */
  #push(index, id, relation) {
    if (!index.has(id)) index.set(id, []);
    index.get(id).push(relation);
  }

  /**
   * Look an entity up.
   *
   * @param {string} id The entity's id.
   * @return {?Entity} The entity, or null when there is none.
   */
  entity(id) {
    return this.#byId.get(id) ?? null;
  }

  /**
   * The entity containing another.
   *
   * @param {Entity} entity The entity.
   * @return {?Entity} Its parent, or null at the top level.
   */
  parentOf(entity) {
    return entity.parent === null ? null : this.#byId.get(entity.parent);
  }

  /**
   * The entities directly inside another.
   *
   * @param {Entity} entity The entity.
   * @return {Entity[]} Its children, ordered by qualified name.
   */
  childrenOf(entity) {
    return this.#children.get(entity.id) ?? [];
  }

  /**
   * The entities containing another, innermost first.
   *
   * @param {Entity} entity The entity.
   * @return {Entity[]} Its parent, grandparent and so on.
   */
  ancestorsOf(entity) {
    const out = [];
    for (let p = this.parentOf(entity); p !== null; p = this.parentOf(p)) out.push(p);
    return out;
  }

  /**
   * Everything inside an entity, at any depth.
   *
   * @param {Entity} entity The entity.
   * @return {Entity[]} Its descendants, depth first.
   */
  descendantsOf(entity) {
    const out = [];
    const walk = (e) => {
      for (const c of this.childrenOf(e)) {
        out.push(c);
        walk(c);
      }
    };
    walk(entity);
    return out;
  }

  /**
   * Whether one entity contains another, at any depth.
   *
   * @param {Entity} ancestor The possible container.
   * @param {Entity} entity The possible contained entity.
   * @return {boolean} True when ancestor is an ancestor of entity.
   */
  isAncestor(ancestor, entity) {
    for (let p = this.parentOf(entity); p !== null; p = this.parentOf(p)) {
      if (p === ancestor) return true;
    }
    return false;
  }

  /**
   * An entity's outgoing relations.
   *
   * @param {Entity} entity The entity.
   * @return {Relation[]} The relations that start at it.
   */
  outgoing(entity) {
    return this.#outgoing.get(entity.id) ?? [];
  }

  /**
   * An entity's incoming relations.
   *
   * @param {Entity} entity The entity.
   * @return {Relation[]} The relations that end at it.
   */
  incoming(entity) {
    return this.#incoming.get(entity.id) ?? [];
  }

  /**
   * The core class of an entity's kind.
   *
   * @param {Entity} entity The entity.
   * @return {string} scope, type, callable or variable; "other" when the
   * kind is not described.
   */
  kindClass(entity) {
    return this.entityKinds[entity.kind]?.class ?? 'other';
  }

  /**
   * The display name of an entity's kind.
   *
   * @param {Entity} entity The entity.
   * @return {string} The label.
   */
  kindLabel(entity) {
    return this.entityKinds[entity.kind]?.label ?? entity.kind;
  }

  /**
   * The category of a relation kind.
   *
   * @param {string} kind The relation kind.
   * @return {string} structure, behaviour, ownership or data; "other" when
   * the kind is not described.
   */
  relationCategory(kind) {
    return this.relationKinds[kind]?.category ?? 'other';
  }

  /**
   * The name of a relation kind, read from source to target.
   *
   * @param {string} kind The relation kind.
   * @return {string} The name, such as "calls".
   */
  relationLabel(kind) {
    return this.relationKinds[kind]?.label ?? kind;
  }

  /**
   * The name of a relation kind read the other way, from target to source,
   * for lists of what uses something.
   *
   * @param {string} kind The relation kind.
   * @return {string} The name, such as "called by"; for a kind the graph
   * gives no such name, the plain name with an arrow back, such as "← calls".
   */
  relationInverse(kind) {
    return this.relationKinds[kind]?.inverse || `← ${this.relationLabel(kind)}`;
  }
}
