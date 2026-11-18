/**
 * Finds entities by what the user typed. A name matches best when it is the
 * whole qualified name, then the whole name, then the start of the name, then
 * anywhere in the name, then anywhere in the qualified name. Among equal
 * matches, scopes and types come before members, since they are what people
 * usually look for.
 */
export class EntitySearch {
  /** The graph to search. @type {Graph} */
  #graph;

  /** How the kinds of entity rank, best first. @type {string[]} */
  static CLASS_ORDER = ['scope', 'type', 'callable', 'variable'];

  /**
   * Create a search over a graph.
   *
   * @param {Graph} graph The graph to search.
   */
  constructor(graph) {
    this.#graph = graph;
  }

  /**
   * How well an entity matches the text.
   *
   * @param {Entity} entity The entity.
   * @param {string} text The lower-cased text.
   * @return {number} 0 for the best match up to 4, or -1 for no match.
   */
  #rank(entity, text) {
    const qname = entity.qname.toLowerCase();
    const name = entity.name.toLowerCase();
    if (qname === text) return 0;
    if (name === text) return 1;
    if (name.startsWith(text)) return 2;
    if (name.includes(text)) return 3;
    if (qname.includes(text)) return 4;
    return -1;
  }

  /**
   * Find the entities that match, best first.
   *
   * @param {string} query What the user typed.
   * @param {number} [limit] The most results to return.
   * @return {Entity[]} The matches, best first; empty for an empty query.
   */
  find(query, limit = 12) {
    const text = query.trim().toLowerCase();
    if (text === '') return [];
    const order = EntitySearch.CLASS_ORDER;
    const scored = [];
    for (const entity of this.#graph.entities) {
      const rank = this.#rank(entity, text);
      if (rank < 0) continue;
      const kind = order.indexOf(this.#graph.kindClass(entity));
      scored.push({ entity, rank, kind: kind < 0 ? order.length : kind });
    }
    scored.sort(
      (a, b) =>
        a.rank - b.rank ||
        a.kind - b.kind ||
        a.entity.qname.length - b.entity.qname.length ||
        a.entity.qname.localeCompare(b.entity.qname),
    );
    return scored.slice(0, limit).map((s) => s.entity);
  }
}
