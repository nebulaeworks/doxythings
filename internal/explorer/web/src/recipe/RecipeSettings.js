import { CERTAINTY_ORDER } from '../model/Relation.js';

/**
 * The settings of a recipe that apply to the whole view: which relation
 * kinds are drawn, which certainty levels, and the lightest edge worth
 * drawing. Settings are immutable.
 */
export class RecipeSettings {
  /** The relation kinds to draw. @type {string[]} */
  relations;

  /** Edges lighter than this are hidden. @type {number} */
  minWeight;

  /** The certainty levels to draw. @type {string[]} */
  certainty;

  /** Whether to show entities a macro generated, such as test cases. @type {boolean} */
  showGenerated;

  /** The access levels of members to show: public, protected, private. @type {string[]} */
  access;

  /**
   * The settings a new recipe starts with: calls, inheritance and
   * ownership, every certainty level and no weight threshold.
   *
   * @type {{relations: string[], minWeight: number, certainty: string[], showGenerated: boolean, access: string[]}}
   */
  static DEFAULTS = Object.freeze({
    showGenerated: false,
    access: ['public', 'protected', 'private'],
    relations: ['calls', 'inherits', 'owns'],
    minWeight: 1,
    certainty: [...CERTAINTY_ORDER],
  });

  /**
   * Create settings.
   *
   * @param {object} [values] Any of the settings above; the
   * rest take their defaults.
   */
  constructor(values = {}) {
    const v = { ...RecipeSettings.DEFAULTS, ...values };
    this.relations = Object.freeze([...v.relations]);
    this.minWeight = v.minWeight;
    this.certainty = Object.freeze([...v.certainty]);
    this.showGenerated = Boolean(v.showGenerated);
    this.access = Object.freeze([...v.access]);
    Object.freeze(this);
  }

  /**
   * Settings with some values replaced.
   *
   * @param {object} patch The values to replace.
   * @return {RecipeSettings} New settings.
   */
  with(patch) {
    return new RecipeSettings({ ...this.toJSON(), ...patch });
  }

  /**
   * The settings as saved in a recipe.
   *
   * @return {object} A plain object.
   */
  toJSON() {
    return {
      relations: [...this.relations],
      minWeight: this.minWeight,
      certainty: [...this.certainty],
      showGenerated: this.showGenerated,
      access: [...this.access],
    };
  }
}
