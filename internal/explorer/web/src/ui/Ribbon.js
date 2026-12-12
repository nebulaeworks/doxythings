/**
 * A band under the toolbar that its button opens and shuts, like a ribbon
 * that can be hidden. Open, it pushes the picture down rather than covering
 * it, so what it changes stays in view; it stays as it is until the button is
 * pressed again, and the browser remembers which.
 */
export class Ribbon {
  /** Where the open or shut state is remembered. @type {string} */
  static KEY = 'doxythings.ribbon';

  /** The band. @type {HTMLElement} */
  #band;

  /** The button that opens and shuts it. @type {HTMLButtonElement} */
  #button;

  /** Remembers the state, or null. @type {?Storage} */
  #storage;

  /**
   * Join a band to its button and restore its last state.
   *
   * @param {HTMLElement} band The band.
   * @param {HTMLButtonElement} button The button.
   * @param {?Storage} [storage] Remembers whether it was open.
   */
  constructor(band, button, storage = null) {
    this.#band = band;
    this.#button = button;
    this.#storage = storage;
    if (band.id) button.setAttribute('aria-controls', band.id);
    button.addEventListener('click', () => this.toggle());
    let open = false;
    try {
      open = storage?.getItem(Ribbon.KEY) === 'open';
    } catch {
      // blocked storage: start shut
    }
    this.#show(open);
  }

  /**
   * Whether the band is open.
   *
   * @return {boolean} True when open.
   */
  get open() {
    return this.#band.classList.contains('open');
  }

  /**
   * Open the band if it is shut, or shut it if it is open, and remember.
   */
  toggle() {
    this.#show(!this.open);
    try {
      this.#storage?.setItem(Ribbon.KEY, this.open ? 'open' : 'shut');
    } catch {
      // blocked storage: not remembered
    }
  }

  /**
   * Show the band open or shut. Shut, its controls cannot be reached.
   *
   * @param {boolean} open Whether to open it.
   */
  #show(open) {
    this.#band.classList.toggle('open', open);
    this.#band.inert = !open;
    this.#button.setAttribute('aria-expanded', String(open));
  }
}
