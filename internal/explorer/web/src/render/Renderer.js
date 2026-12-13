/**
 * Draws a laid-out view and reports what the user does to it. Subclasses wrap
 * a drawing library; the rest of the application only knows this interface.
 */
export class Renderer {
  /** The functions the renderer calls when the user acts. @type {RendererHandlers} */
  handlers;

  /**
   * Create a renderer.
   *
   * @param {RendererHandlers} handlers What to call when the user acts:
   * select(id, additive), activate(id), context(id, x, y), background(), and
   * optionally inside(id), for a click on a class's inside view mark, and
   * hover(id, x, y), told the line under the pointer, or null when it
   * leaves one, and depth(id, by), for a click on the depth stepper of a
   * focused box, with -1 or +1.
   */
  constructor(handlers) {
    if (new.target === Renderer) throw new TypeError('Renderer is abstract');
    this.handlers = handlers;
  }

  /**
   * Draw a view.
   *
   * @param {View} view The view.
   * @param {Layout} layout Where every box goes.
   * @param {Selection} selection The selected entities.
   * @param {boolean} fit Whether to fit the whole view on screen afterwards.
   */
  render(view, layout, selection, fit) {
    throw new Error(`${this.constructor.name} must define render`);
  }

  /**
   * Mark which entities are selected.
   *
   * @param {Selection} selection The selected entities.
   */
  select(selection) {
    throw new Error(`${this.constructor.name} must define select`);
  }

  /**
   * Light up some lines and the boxes along them, and fade everything else.
   *
   * @param {?Set<string>} edgeIds The ids of the lines to light up, or null
   * to put everything back to normal.
   * @param {Set<string>} nodeIds The ids of the boxes along those lines.
   */
  highlight(edgeIds, nodeIds) {
    throw new Error(`${this.constructor.name} must define highlight`);
  }

  /**
   * Fit the whole view on screen.
   */
  fit() {
    throw new Error(`${this.constructor.name} must define fit`);
  }

  /**
   * Zoom in or out around the middle of the picture.
   *
   * @param {number} factor Above 1 zooms in, below 1 zooms out.
   */
  zoomBy(factor) {
    throw new Error(`${this.constructor.name} must define zoomBy`);
  }

  /**
   * Slide the picture across the screen.
   *
   * @param {number} dx Pixels to the right; negative moves it left.
   * @param {number} dy Pixels down; negative moves it up.
   */
  panBy(dx, dy) {
    throw new Error(`${this.constructor.name} must define panBy`);
  }

  /**
   * Move the view so an entity is in the middle.
   *
   * @param {string} id The entity's id.
   */
  centerOn(id) {
    throw new Error(`${this.constructor.name} must define centerOn`);
  }

  /**
   * Light some boxes up while the pointer is over something that stands for
   * them elsewhere on the page.
   *
   * @param {?Set<string>} ids The boxes' ids, or null to put them back.
   */
  spot(ids) {}

  /**
   * Redo the styling, for example after the colour scheme changed.
   */
  restyle() {
    throw new Error(`${this.constructor.name} must define restyle`);
  }

  /**
   * Put a coloured glow behind some boxes.
   *
   * @param {?Map<string, {colour: string, opacity: number}>} glows The glow
   * of each box, by id; null for none.
   */
  underlay(glows) {}

  /**
   * A picture of the whole view.
   *
   * @return {Promise<Blob>} The image.
   */
  image() {
    throw new Error(`${this.constructor.name} must define image`);
  }
}
