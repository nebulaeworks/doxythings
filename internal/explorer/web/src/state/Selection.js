/**
 * The entities the user has selected. A selection is immutable; changing it
 * makes a new one.
 */
export class Selection {
  /** The selected entity ids. @type {Set<string>} */
  #ids;

  /**
   * Create a selection.
   *
   * @param {Iterable<string>} [ids] The selected entity ids.
   */
  constructor(ids = []) {
    this.#ids = new Set(ids);
  }

  /**
   * A selection with nothing in it.
   *
   * @return {Selection} The empty selection.
   */
  static empty() {
    return new Selection();
  }

  /**
   * The selected ids, in the order they were added.
   *
   * @return {string[]} The ids.
   */
  get ids() {
    return [...this.#ids];
  }

  /**
   * How many entities are selected.
   *
   * @return {number} The count.
   */
  get size() {
    return this.#ids.size;
  }

  /**
   * Whether an entity is selected.
   *
   * @param {string} id The entity's id.
   * @return {boolean} True when it is selected.
   */
  has(id) {
    return this.#ids.has(id);
  }

  /**
   * The selection with an entity added.
   *
   * @param {string} id The entity's id.
   * @return {Selection} A new selection.
   */
  with(id) {
    return new Selection([...this.#ids, id]);
  }

  /**
   * The selection with an entity removed.
   *
   * @param {string} id The entity's id.
   * @return {Selection} A new selection.
   */
  without(id) {
    return new Selection([...this.#ids].filter((x) => x !== id));
  }

  /**
   * The selection with an entity added, or removed if it was there.
   *
   * @param {string} id The entity's id.
   * @return {Selection} A new selection.
   */
  toggle(id) {
    return this.has(id) ? this.without(id) : this.with(id);
  }

  /**
   * A selection of one entity.
   *
   * @param {string} id The entity's id.
   * @return {Selection} A new selection.
   */
  static only(id) {
    return new Selection([id]);
  }

  /**
   * Whether another selection holds the same entities.
   *
   * @param {Selection} other The other selection.
   * @return {boolean} True when both hold the same ids.
   */
  equals(other) {
    return this.size === other.size && this.ids.every((id) => other.has(id));
  }
}
