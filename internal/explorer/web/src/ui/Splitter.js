/**
 * A handle the user drags to size part of the page: the sidebar's width, or
 * how tall the entity tree may grow. The arrow keys move it too, a double
 * click puts it back, and the size is remembered in the browser. The size
 * goes into a CSS variable, so the style sheet decides what it applies to.
 */
export class Splitter {
  /** How far one arrow key press moves the handle, in pixels. @type {number} */
  static STEP = 24;

  /**
   * What a handle sizes.
   *
   * @typedef {{host: HTMLElement, variable: string, axis: string, key: string,
   *   min: number, max: function(): number, start: function(): number,
   *   size: function(): number}} SplitterTarget
   * host gets the CSS variable, such as "--sidebar-width"; axis is "x" for a
   * width or "y" for a height; key names the remembered size; start gives the
   * page coordinate the size is measured from, and size the size now.
   */

  /** The handle. @type {HTMLElement} */
  #handle;

  /** What it sizes. @type {SplitterTarget} */
  #target;

  /** Where the size is remembered, or null. @type {?Storage} */
  #storage;

  /**
   * Create the handle's behaviour.
   *
   * @param {HTMLElement} handle The handle.
   * @param {SplitterTarget} target What it sizes.
   * @param {?Storage} storage Where to remember the size, or null.
   */
  constructor(handle, target, storage) {
    this.#handle = handle;
    this.#target = target;
    this.#storage = storage;
  }

  /**
   * Restore the remembered size and start listening to the handle.
   */
  start() {
    let saved = null;
    try {
      saved = Number(this.#storage?.getItem(this.#target.key));
    } catch {
      // storage can be blocked; the default size stands
    }
    if (saved) this.#apply(saved);
    const h = this.#handle;
    const along = (e) => (this.#target.axis === 'x' ? e.clientX : e.clientY);
    h.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      h.setPointerCapture(e.pointerId);
      h.classList.add('dragging');
    });
    h.addEventListener('pointermove', (e) => {
      if (!h.hasPointerCapture(e.pointerId)) return;
      this.#set(along(e) - this.#target.start());
    });
    const end = (e) => {
      if (h.hasPointerCapture(e.pointerId)) h.releasePointerCapture(e.pointerId);
      h.classList.remove('dragging');
    };
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
    h.addEventListener('dblclick', () => this.reset());
    h.addEventListener('keydown', (e) => {
      const keys =
        this.#target.axis === 'x' ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 };
      if (!(e.key in keys)) return;
      e.preventDefault();
      this.#set(this.#target.size() + keys[e.key] * Splitter.STEP);
    });
  }

  /**
   * Go back to the default size and forget the remembered one.
   */
  reset() {
    this.#target.host.style.removeProperty(this.#target.variable);
    this.#handle.removeAttribute('aria-valuenow');
    try {
      this.#storage?.removeItem(this.#target.key);
    } catch {
      // nothing was remembered
    }
  }

  /**
   * Set the size and remember it.
   *
   * @param {number} size The size wanted, in pixels.
   */
  #set(size) {
    const s = this.#apply(size);
    try {
      this.#storage?.setItem(this.#target.key, String(s));
    } catch {
      // the size still applies for this visit
    }
  }

  /**
   * Set the size, kept between the smallest and largest allowed.
   *
   * @param {number} size The size wanted, in pixels.
   * @return {number} The size set.
   */
  #apply(size) {
    const t = this.#target;
    const s = Math.round(Math.min(Math.max(t.min, t.max()), Math.max(t.min, size)));
    t.host.style.setProperty(t.variable, `${s}px`);
    this.#handle.setAttribute('aria-valuenow', String(s));
    return s;
  }
}
