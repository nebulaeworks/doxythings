/**
 * Decides where the boxes of a view go. Subclasses wrap a layout algorithm;
 * the rest of the application only knows this interface.
 */
export class LayoutEngine {
  /**
   * Create a layout engine.
   */
  constructor() {
    if (new.target === LayoutEngine) throw new TypeError('LayoutEngine is abstract');
  }

  /**
   * Lay a view out.
   *
   * @param {View} view The view.
   * @return {Promise<Layout>} Where every box goes.
   */
  async layout(view) {
    throw new Error(`${this.constructor.name} must define layout`);
  }
}
