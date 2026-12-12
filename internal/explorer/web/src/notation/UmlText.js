/**
 * Writes entities the way a UML class diagram does: a visibility mark, the
 * name, the parameters and the type, such as "+ push(T) : void". It knows the
 * core classes of entity kinds only, so it works for any language whose
 * adapter fills in access levels and declared types.
 */
export class UmlText {
  /** The visibility mark of each access level. @type {Object<string, string>} */
  static VISIBILITY = { public: '+', protected: '#', private: '-', package: '~' };

  /** The graph, which knows each entity kind's core class. @type {Graph} */
  #graph;

  /**
   * Create a writer.
   *
   * @param {Graph} graph The graph the entities come from.
   */
  constructor(graph) {
    this.#graph = graph;
  }

  /**
   * The stereotype UML shows above a type's or scope's name, such as
   * "«struct»". A plain class and a namespace need none: the box's shape says
   * what they are.
   *
   * @param {Entity} entity The entity.
   * @return {string} The stereotype with its guillemets, or "".
   */
  stereotype(entity) {
    const named = {
      class: '',
      namespace: '',
      struct: 'struct',
      union: 'union',
      enum: 'enumeration',
      'class-template': 'template',
    };
    const name = entity.kind in named ? named[entity.kind] : entity.kind;
    return name ? `«${name}»` : '';
  }

  /**
   * Split a function's type into what it returns and its parameter list.
   *
   * @param {string} sig The type, such as "double (int) const".
   * @return {{returns: string, params: string}} The return type, "" when
   * there is none, and the parameters with any qualifiers after them, such
   * as "(int) const".
   */
  static splitSignature(sig) {
    const open = sig.indexOf('(');
    if (open < 0) return { returns: '', params: '' };
    return { returns: sig.slice(0, open).trim(), params: sig.slice(open) };
  }

  /**
   * The types of a function's parameters, from its type.
   *
   * @param {string} sig The function's type, such as
   * "void (std::map<int, int>, double) const".
   * @return {string[]} The parameter types, such as
   * ["std::map<int, int>", "double"]; empty when it takes none.
   */
  static parameterTypes(sig) {
    const { params } = UmlText.splitSignature(sig);
    if (!params) return [];
    const out = [];
    let depth = 0;
    let current = '';
    for (const ch of params.slice(1)) {
      if (depth === 0 && ch === ')') break;
      if ('<([{'.includes(ch)) depth++;
      if ('>)]}'.includes(ch)) depth--;
      if (depth === 0 && ch === ',') {
        out.push(current.trim());
        current = '';
      } else current += ch;
    }
    if (current.trim()) out.push(current.trim());
    return out.filter((t) => t !== 'void');
  }

  /**
   * A member written as a UML attribute or operation, or a type written with
   * its stereotype. Entities without an access level, such as free functions,
   * get no visibility mark.
   *
   * @param {Entity} entity The entity.
   * @return {string} The text, such as "- size_ : std::size_t".
   */
  member(entity) {
    const mark = UmlText.VISIBILITY[entity.access] ?? '';
    const prefix = mark ? `${mark} ` : '';
    const kindClass = this.#graph.kindClass(entity);
    if (kindClass === 'callable') {
      const { returns, params } = UmlText.splitSignature(entity.sig);
      const ret = returns && returns !== 'void' && !this.#isStructor(entity) ? ` : ${returns}` : '';
      return `${prefix}${entity.name}${params || '()'}${ret}`;
    }
    if (kindClass === 'variable') return `${prefix}${entity.name}${entity.sig ? ` : ${entity.sig}` : ''}`;
    const stereotype = this.stereotype(entity);
    return `${prefix}${stereotype ? `${stereotype} ` : ''}${entity.name}`;
  }

  /**
   * How UML styles a member's text: static members are underlined, abstract
   * ones are in italics.
   *
   * @param {Entity} entity The entity.
   * @return {{underline: boolean, italic: boolean}} The text style.
   */
  style(entity) {
    return {
      underline: Boolean(entity.attrs.static),
      italic: Boolean(entity.attrs.pure || entity.attrs.abstract),
    };
  }

  /**
   * Whether an entity is a constructor or destructor, whose type names no
   * return value worth showing.
   *
   * @param {Entity} entity The entity.
   * @return {boolean} True for constructors and destructors.
   */
  #isStructor(entity) {
    return entity.kind === 'constructor' || entity.kind === 'destructor';
  }
}
