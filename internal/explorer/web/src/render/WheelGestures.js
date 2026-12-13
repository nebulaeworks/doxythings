/**
 * Decides what a scroll-wheel event over the picture means: zoom or pan.
 * The user says which device they use, with a switch in the toolbar:
 *
 * - "mouse": the wheel zooms, as it always has;
 * - "trackpad": two fingers pan, in any direction.
 *
 * A pinch arrives with the Ctrl key reported as held, and always zooms, so
 * Ctrl+wheel zooms with a mouse too.
 *
 * Until the user has chosen, the first event that clearly comes from one
 * device or the other sets the switch, once, and that choice is remembered
 * like one the user made. Many events prove nothing either way; those leave
 * the switch alone, so it never flips back and forth.
 */
export class WheelGestures {
  /** Where the device is remembered. @type {string} */
  static KEY = 'doxythings.scroll';

  /** The devices, with what each does. @type {Array<{id: string, label: string}>} */
  static CHOICES = [
    { id: 'mouse', label: 'Mouse: the wheel zooms' },
    { id: 'trackpad', label: 'Trackpad: two fingers pan, pinch zooms' },
  ];

  /** A vertical step smaller than this, in pixels, comes from a trackpad. @type {number} */
  static SMALL_STEP = 16;

  /** Where the device is remembered, or null. @type {?Storage} */
  #storage;

  /** The device: "mouse" or "trackpad". @type {string} */
  #device = 'mouse';

  /** Whether the device is settled: chosen, remembered, or clearly seen once. @type {boolean} */
  #settled = false;

  /** What to call when the device changes. @type {Array<function(string): void>} */
  #listeners = [];

  /**
   * Create the interpreter.
   *
   * @param {?Storage} storage Where to remember the device, or null.
   */
  constructor(storage = null) {
    this.#storage = storage;
    let saved = null;
    try {
      saved = storage?.getItem(WheelGestures.KEY);
    } catch {
      // storage can be blocked; the device is worked out again
    }
    // Earlier versions saved "zoom" and "pan".
    const device = { mouse: 'mouse', zoom: 'mouse', trackpad: 'trackpad', pan: 'trackpad' }[saved];
    if (device) {
      this.#device = device;
      this.#settled = true;
    }
  }

  /**
   * The device.
   *
   * @return {string} "mouse" or "trackpad".
   */
  get device() {
    return this.#device;
  }

  /**
   * Call a function whenever the device changes, by the user's hand or by
   * the first clear evidence.
   *
   * @param {function(string): void} listener Gets the new device.
   */
  onChange(listener) {
    this.#listeners.push(listener);
  }

  /**
   * Set the device, and remember it.
   *
   * @param {string} device "mouse" or "trackpad".
   */
  choose(device) {
    if (!WheelGestures.CHOICES.some((c) => c.id === device)) return;
    this.#settled = true;
    try {
      this.#storage?.setItem(WheelGestures.KEY, device);
    } catch {
      // the choice still applies for this visit
    }
    if (device === this.#device) return;
    this.#device = device;
    for (const l of this.#listeners) l(device);
  }

  /**
   * Take over the scroll wheel and trackpad over a Cytoscape picture:
   * pinching or Ctrl+scrolling zooms around the pointer; plain scrolling
   * zooms or pans as meaning decides. The listener sits above Cytoscape's
   * own and stops the event, so Cytoscape still handles touch screens but
   * not the wheel. Every picture given to the same gestures follows the
   * same switch.
   *
   * @param {HTMLElement} container The element the picture is drawn in.
   * @param {function(): ?object} cy Gives the Cytoscape instance, or null
   * before there is one.
   */
  listen(container, cy) {
    const host = container.parentElement ?? container;
    host.addEventListener(
      'wheel',
      (e) => {
        const view = cy();
        if (view === null || !container.contains(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        view.stop(); // the hand on the wheel wins over a zoom or pan still animating
        const d = WheelGestures.pixels(e);
        if (this.meaning(e) === 'pan') {
          view.panBy({ x: -d.x, y: -d.y });
          return;
        }
        // A pinch sends small steps, a mouse wheel large ones; both scale smoothly.
        const factor = Math.exp(-d.y * (e.ctrlKey ? 0.01 : 0.002));
        const level = Math.min(view.maxZoom(), Math.max(view.minZoom(), view.zoom() * factor));
        const box = container.getBoundingClientRect();
        view.zoom({ level, renderedPosition: { x: e.clientX - box.left, y: e.clientY - box.top } });
      },
      { capture: true, passive: false },
    );
  }

  /**
   * What a wheel event means. Until the device is settled, an event that
   * clearly comes from one device settles it.
   *
   * @param {WheelEvent} event The event; deltaX, deltaY, deltaMode, ctrlKey,
   * metaKey, shiftKey and wheelDeltaY are read.
   * @return {string} "zoom" or "pan".
   */
  meaning(event) {
    if (event.ctrlKey || event.metaKey) return 'zoom';
    if (!this.#settled) {
      const seen = WheelGestures.evidence(event);
      if (seen !== null) this.choose(seen);
    }
    return this.#device === 'trackpad' ? 'pan' : 'zoom';
  }

  /**
   * What an event clearly says about the device it came from, if anything.
   *
   * @param {object} event The wheel event.
   * @return {?string} "mouse", "trackpad", or null when it proves nothing.
   */
  static evidence(event) {
    if (event.deltaMode !== 0) return 'mouse'; // lines or pages: a wheel
    if (event.deltaX !== 0 && !event.shiftKey) return 'trackpad'; // a wheel only goes up and down
    const dy = Math.abs(event.deltaY);
    if (dy === 0) return null;
    // Chrome and Safari also report the raw delta: three times the scroll for
    // a trackpad, whole notches of 120 for a wheel.
    const raw = Math.abs(event.wheelDeltaY ?? 0);
    if (raw > 0 && raw === dy * 3) return 'trackpad';
    if (raw >= 120 && raw % 120 === 0) return 'mouse';
    if (!Number.isInteger(dy) || dy < WheelGestures.SMALL_STEP) return 'trackpad';
    return null;
  }

  /**
   * How far an event moves, in pixels.
   *
   * @param {object} event The wheel event.
   * @return {{x: number, y: number}} The movement.
   */
  static pixels(event) {
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1;
    return { x: event.deltaX * scale, y: event.deltaY * scale };
  }
}
