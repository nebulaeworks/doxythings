/**
 * Selects entities. A matcher holds up to six conditions and an entity must
 * satisfy every one that is set: a pattern over its qualified name, its
 * kind or core class, a tag, access, linkage, and a pattern over the file it
 * is defined in.
 */
export class Matcher {
  /** The conditions, as written in the recipe. @type {Object<string, string>} */
  #spec;

  /**
   * Create a matcher.
   *
   * @param {Object<string, string>} spec The conditions: qname, kind, tag,
   * access, linkage and file, each optional.
   */
  constructor(spec = {}) {
    this.#spec = Object.freeze({ ...spec });
  }

  /**
   * The conditions, for saving.
   *
   * @return {Object<string, string>} A copy of the conditions.
   */
  toJSON() {
    return { ...this.#spec };
  }

  /**
   * A short description for the recipe list.
   *
   * @return {string} The conditions, such as "qname **::detail::**".
   */
  describe() {
    return Object.entries(this.#spec)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ');
  }

  /**
   * Whether an entity satisfies every condition.
   *
   * @param {Entity} entity The entity to test.
   * @param {Graph} graph The graph it belongs to.
   * @return {boolean} True when all conditions hold.
   */
  matches(entity, graph) {
    const s = this.#spec;
    if (s.qname !== undefined && !Matcher.#globMatches(s.qname, entity.qname, graph.separator))
      return false;
    if (s.kind !== undefined && entity.kind !== s.kind && graph.kindClass(entity) !== s.kind)
      return false;
    if (s.tag !== undefined && !entity.tags.includes(s.tag)) return false;
    if (s.access !== undefined && entity.access !== s.access) return false;
    if (s.linkage !== undefined && entity.linkage !== s.linkage) return false;
    if (s.file !== undefined && !(entity.loc && Matcher.#globMatches(s.file, entity.loc.file, '/')))
      return false;
    return true;
  }

  /**
   * Find every entity that satisfies the conditions.
   *
   * @param {Graph} graph The graph to search.
   * @return {Entity[]} The matching entities.
   */
  select(graph) {
    return graph.entities.filter((e) => this.matches(e, graph));
  }

  /**
   * Test a qualified name against a pattern, one segment at a time: "*"
   * stands for any one segment and "**" for any number, including none.
   *
   * @param {string} pattern The pattern.
   * @param {string} qname The qualified name.
   * @param {string} separator The graph's scope separator.
   * @return {boolean} True when the name matches.
   */
  static #globMatches(pattern, qname, separator) {
    const pat = pattern.split(separator);
    const name = qname.split(separator);
    const match = (p, n) => {
      if (p === pat.length) return n === name.length;
      if (pat[p] === '**') {
        for (let k = n; k <= name.length; k++) if (match(p + 1, k)) return true;
        return false;
      }
      if (n === name.length) return false;
      return Matcher.#segmentRegExp(pat[p], separator).test(name[n]) && match(p + 1, n + 1);
    };
    return match(0, 0);
  }

  /**
   * Turn a pattern segment with "*" wildcards into a regular expression.
   *
   * @param {string} segment The segment.
   * @param {string} separator The separator it must not match across.
   * @return {RegExp} An anchored expression.
   */
  static #segmentRegExp(segment, separator) {
    const escaped = segment.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    const sep = separator.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escaped.replace(/\*/g, `(?:(?!${sep}).)*`)}$`);
  }
}
