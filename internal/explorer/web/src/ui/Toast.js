import { Dom } from './Dom.js';

/**
 * A short message over the page that goes away by itself, for things that
 * went wrong without the user asking, such as a link that cannot be read.
 */
export class Toast {
  /** How long a message stays, in milliseconds. @type {number} */
  static SHOWN_MS = 7000;

  /** The page to show messages on. @type {Document} */
  #document;

  /**
   * Create a toast.
   *
   * @param {Document} document The page to show messages on.
   */
  constructor(document) {
    this.#document = document;
  }

  /**
   * Show a message.
   *
   * @param {string} text The message.
   */
  show(text) {
    const note = Dom.el('div', { class: 'toast', attrs: { role: 'status' }, text });
    this.#document.body.append(note);
    setTimeout(() => note.remove(), Toast.SHOWN_MS);
  }
}
