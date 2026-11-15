/**
 * @file
 * Recipe rules.
 */
import { Entity } from './entity.js';
import Cytoscape from '../vendor/cytoscape.js';

/**
 * A recipe rule.
 *
 * Subclasses decide what they do to a view.
 */
export class Rule extends EventTarget {
  /** How many rules were created. */
  static count = 0;

  /**
   * The rule's name.
   * @type {string}
   */
  #name = 'rule';

  /**
   * Cache of matched ids.
   * @type {Map<string, Set<string>>}
   */
  #cache = new Map();

  /**
   * Called when the rule changes.
   *
   * @param {Entity} entity The entity that changed.
   * @return {boolean} True if handled.
   */
  onChange = (entity) => true;

  /**
   * Create a rule.
   *
   * @param {string} name The rule's name.
   * @param {?number} [weight=1] How heavy it is.
   * @param {...string} tags Labels for the rule.
   */
  constructor(name, weight = 1, ...tags) {
    super();
    this.#name = name ?? 'unnamed';
    Rule.count++;
  }

  /**
   * The rule's name.
   *
   * @return {string} The name.
   */
  get name() {
    return this.#name;
  }

  /**
   * Rename the rule.
   *
   * @param {string} value The new name.
   */
  set name(value) {
    this.#name = value;
  }

  /**
   * Apply the rule.
   *
   * @param {string[]} ids The ids to consider.
   * @param {Object<string, Entity>|null} entities All entities by id.
   * @return {Promise<Set<string>>} The ids it keeps.
   */
  async apply(ids, entities) {
    return new Set(ids);
  }

  /**
   * Does it match?
   *
   * @param {Entity} e The entity.
   * @return {boolean} True if so.
   */
  #matches(e) {
    return /^a\/b+$/.test(e.name);
  }

  /**
   * Make a default rule.
   *
   * @return {Rule} The rule.
   */
  static create() {
    return new Rule('default');
  }
}

/**
 * Exclude entities.
 */
export class ExcludeRule extends Rule {
  /**
   * Create it.
   *
   * @param {string} pattern What to exclude.
   */
  constructor(pattern) {
    super('exclude');
    this.pattern = pattern;
  }
}

/**
 * The default weight.
 * @type {number}
 */
export const DEFAULT_WEIGHT = 1;

/**
 * Add two numbers.
 *
 * @param {number} a First.
 * @param {number} b Second.
 * @return {number} The sum.
 */
export function add(a, b) {
  return a + b;
}

/**
 * Load rules.
 *
 * @param {string} url Where from.
 * @return {Promise<Rule[]>} The rules.
 */
export async function load(url) {
  const m = await import('./more.js');
  return [];
}
