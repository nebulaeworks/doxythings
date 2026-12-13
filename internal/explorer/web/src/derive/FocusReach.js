import { FocusRule } from '../recipe/FocusRule.js';

/**
 * How a focus reached each entity it keeps: which entities are in focus
 * themselves, how deep each of those looks, and for everything pulled in
 * around them, how many relations away it is, from which focused entity and
 * through which relation. Where several focuses reach an entity, the
 * nearest counts.
 */
export class FocusReach {
  /** The graph, to name entities and relations; null names neither. @type {?Graph} */
  #graph;

  /** How each entity was reached, by id. @type {Map<string, {hops: number, from: Entity, via: ?Relation}>} */
  #reached = new Map();

  /** How deep the focus on each focused entity looks, by id. @type {Map<string, number>} */
  #focal = new Map();

  /**
   * Create an empty record.
   *
   * @param {?Graph} [graph] The graph, to name entities and relations in notes.
   */
  constructor(graph = null) {
    this.#graph = graph;
  }

  /**
   * Record an entity a focus starts from.
   *
   * @param {Entity} entity The entity in focus.
   * @param {number} depth How many relations the focus follows from it.
   */
  focus(entity, depth) {
    this.#focal.set(entity.id, Math.max(depth, this.#focal.get(entity.id) ?? 0));
  }

  /**
   * Record how a focus reached an entity, unless another reached it sooner.
   *
   * @param {Entity} entity The entity reached.
   * @param {number} hops How many relations away it is; 0 for the focused
   * entities and what is inside them.
   * @param {Entity} from The focused entity it was reached from.
   * @param {?Relation} via The relation that reached it, or null at 0 hops.
   */
  reach(entity, hops, from, via) {
    const was = this.#reached.get(entity.id);
    if (was === undefined || hops < was.hops) this.#reached.set(entity.id, { hops, from, via });
  }

  /**
   * How an entity was reached.
   *
   * @param {string} id The entity's id.
   * @return {?{hops: number, from: Entity, via: ?Relation}} How, or null when
   * no focus reached it.
   */
  of(id) {
    return this.#reached.get(id) ?? null;
  }

  /**
   * Whether an entity is in focus itself, not pulled in.
   *
   * @param {string} id The entity's id.
   * @return {boolean} True when a focus starts from it.
   */
  isFocal(id) {
    return this.#focal.has(id);
  }

  /**
   * How deep the focus on an entity looks.
   *
   * @param {string} id The entity's id.
   * @return {?number} The number of hops, or null when it is not in focus.
   */
  depthOf(id) {
    return this.#focal.get(id) ?? null;
  }

  /**
   * A sentence that says why an entity is in the view.
   *
   * @param {string} id The entity's id.
   * @return {?string} For example "2 hops from total: it calls add", or
   * null when no focus reached it.
   */
  note(id) {
    const graph = this.#graph;
    const depth = this.depthOf(id);
    if (depth !== null) return `In focus, showing ${depth >= FocusRule.ALL ? 'everything it reaches' : `${depth} hop${depth === 1 ? '' : 's'} around it`}`;
    const r = this.of(id);
    if (r === null) return null;
    if (r.hops === 0) return `Inside ${r.from.name}, which is in focus`;
    const name = (other) => graph?.entity(other)?.name ?? other;
    const label = (kind) => graph?.relationLabel(kind) ?? kind;
    const link =
      r.via.to === id ? `${name(r.via.from)} ${label(r.via.kind)} it` : `it ${label(r.via.kind)} ${name(r.via.to)}`;
    return `${r.hops} hop${r.hops === 1 ? '' : 's'} from ${r.from.name}: ${link}`;
  }
}
