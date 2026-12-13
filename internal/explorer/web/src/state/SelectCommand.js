import { Command } from './Command.js';
import { Selection } from './Selection.js';

/**
 * Changes which entities are selected.
 */
export class SelectCommand extends Command {
  /** The entity to act on, or null to clear the selection. @type {?string} */
  #id;

  /** How to combine with the current selection: "replace" or "toggle". @type {string} */
  #mode;

  /**
   * Create the command.
   *
   * @param {?string} id The entity's id, or null to clear the selection.
   * @param {string} [mode] "replace" to select only the entity, or "toggle"
   * to add it to the selection or remove it.
   */
  constructor(id, mode = 'replace') {
    super();
    this.#id = id;
    this.#mode = mode;
  }

  /**
   * Change the selection.
   *
   * @param {Store} store The state to change.
   */
  execute(store) {
    if (this.#id === null) store.setSelection(Selection.empty());
    else if (this.#mode === 'toggle') store.setSelection(store.selection.toggle(this.#id));
    else store.setSelection(Selection.only(this.#id));
  }
}
