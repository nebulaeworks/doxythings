import { Component } from './Component.js';
import { Dom } from './Dom.js';

/**
 * Shows an entity's Doxygen documentation page in a modal, so the reader does
 * not leave the explorer.
 */
export class DocModal extends Component {
  /** Where the Doxygen output is, relative to the explorer page. @type {string} */
  #base;

  /**
   * Create the modal.
   *
   * @param {HTMLDialogElement} root The dialog element.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {string} base The address of the Doxygen output, relative to this
   * page and ending in a slash; empty when there is none.
   */
  constructor(root, store, bus, base) {
    super(root, store, bus);
    this.#base = base;
  }

  /**
   * Nothing to draw until the modal is opened.
   */
  render() {}

  /**
   * Respond to a change in the store; the modal does not depend on it.
   */
  update() {}

  /**
   * Whether documentation pages are available.
   *
   * @return {boolean} True when a Doxygen output location was given.
   */
  get available() {
    return this.#base !== '';
  }

  /**
   * Show an entity's documentation.
   *
   * @param {Entity} entity The entity. Nothing happens when it has no page.
   */
  open(entity) {
    if (!entity.doc?.href || !this.available) return;
    const url = this.#base + entity.doc.href;
    Dom.clear(this.root);
    this.root.append(
      Dom.el(
        'header',
        {},
        Dom.el('strong', { text: entity.qname }),
        Dom.el('a', { href: url, target: '_blank', rel: 'noopener', text: 'Open in a new tab' }),
        Dom.el('button', { text: 'Close', on: { click: () => this.root.close() } }),
      ),
      Dom.el('iframe', { src: url, title: `Documentation for ${entity.qname}` }),
    );
    this.root.showModal();
  }
}
