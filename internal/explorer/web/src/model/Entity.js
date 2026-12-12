/**
 * One named thing in the code: a namespace, class, function, field and so on.
 * Entities are immutable values; the graph holds how they relate.
 */
export class Entity {
  /** The opaque id, stable across regenerations. @type {string} */
  id;

  /** The unqualified name. @type {string} */
  name;

  /** The qualified name, joined with the graph's scope separator. @type {string} */
  qname;

  /** The language's kind of entity, such as "class" or "method". @type {string} */
  kind;

  /** The containing entity's id, or null at the top level. @type {?string} */
  parent;

  /** The access level, or null when it does not apply. @type {?string} */
  access;

  /** The linkage, "external" or "internal", or null. @type {?string} */
  linkage;

  /** Where the entity is defined, or null. @type {?{file: string, line: number, endLine: ?number}} */
  loc;

  /**
   * Documentation, or null: brief, details, params and tparams (name, text,
   * dir), returns, throws (type, text), notes (kind, text) and href.
   * @type {?object}
   */
  doc;

  /** The declared type as the language writes it: a function's, such as "double (int) const", or a variable's; or "". @type {string} */
  sig;

  /** A function's parameters, in order, with their names when known. @type {Array<{name: string, type: string}>} */
  params;

  /** Free labels such as "public-api" or "test". @type {string[]} */
  tags;

  /** Boolean properties such as virtual, static or template. @type {Object<string, boolean>} */
  attrs;

  /**
   * Create an entity from its entry in the graph file.
   *
   * @param {object} data The entity as written in the graph file.
   */
  constructor(data) {
    this.id = data.id;
    this.name = data.name;
    this.qname = data.qname;
    this.kind = data.kind;
    this.parent = data.parent ?? null;
    this.access = data.access ?? null;
    this.linkage = data.linkage ?? null;
    this.loc = data.loc ?? null;
    this.doc = data.doc ?? null;
    this.sig = data.sig ?? '';
    this.params = (data.params ?? []).map((p) => ({ name: p.name ?? '', type: p.type ?? '' }));
    this.tags = data.tags ?? [];
    this.attrs = data.attrs ?? {};
    Object.freeze(this);
  }

  /**
   * The parameter list and qualifiers of a function, such as "(int, int) const",
   * or "" for anything else. Overloads differ here.
   *
   * @return {string} The text from the first parenthesis of the type, or "".
   */
  get signature() {
    const open = this.sig.indexOf('(');
    return open < 0 ? '' : this.sig.slice(open);
  }

  /**
   * Whether the entity sits at the top level.
   *
   * @return {boolean} True when it has no parent.
   */
  get isRoot() {
    return this.parent === null;
  }
}
