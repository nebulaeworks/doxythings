/**
 * One box of the view: an entity, with the boxes inside it.
 */
export class ViewNode {
  /** The entity the box shows. @type {Entity} */
  entity;

  /** The box containing this one, or null at the top level. @type {?ViewNode} */
  parent;

  /** The boxes inside this one. @type {ViewNode[]} */
  children = [];

  /** The core class of the entity's kind: scope, type, callable or variable. @type {string} */
  kindClass;

  /** How many entities inside it are not shown. @type {number} */
  hidden = 0;

  /**
   * Whether something directly inside it is not drawn only because the box
   * does not show it, as in a namespace that shows only the namespaces in it.
   * @type {boolean}
   */
  closedInside = false;

  /**
   * Create a box.
   *
   * @param {Entity} entity The entity it shows.
   * @param {?ViewNode} parent The box containing it.
   * @param {string} kindClass The core class of the entity's kind.
   */
  constructor(entity, parent, kindClass) {
    this.entity = entity;
    this.kindClass = kindClass;
    this.parent = parent;
  }

  /**
   * The entity's id, which identifies the box.
   *
   * @return {string} The id.
   */
  get id() {
    return this.entity.id;
  }

  /**
   * The text the box is labelled with: the entity's name, and in brackets how
   * many entities inside it are not shown.
   *
   * @return {string} The label.
   */
  get label() {
    return this.hidden > 0 ? `${this.entity.name} (${this.hidden})` : this.entity.name;
  }

  /**
   * Whether this box contains another, at any depth.
   *
   * @param {ViewNode} other The other box.
   * @return {boolean} True when other is inside this box.
   */
  contains(other) {
    for (let p = other.parent; p !== null; p = p.parent) {
      if (p === this) return true;
    }
    return false;
  }
}
