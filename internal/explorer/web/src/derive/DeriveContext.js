import { FocusReach } from './FocusReach.js';

/**
 * The state a view is built from while a recipe's rules are applied: which
 * entities show their contents, which are excluded, and which neighbourhoods
 * are in focus. Rules write to it; ViewDeriver reads it.
 */
export class DeriveContext {
  /** The graph being viewed. @type {Graph} */
  graph;

  /** The relation kinds the recipe enables. @type {string[]} */
  enabledRelations;

  /** How much of each entity's contents is shown, and the position of the rule that said so. @type {Map<string, {mode: string, at: number}>} */
  #children = new Map();

  /** The position in the recipe of the rule being applied. @type {number} */
  ruleIndex = 0;

  /** The position of the last focus rule, or -1. @type {number} */
  #lastFocus = -1;

  /** The ids of the excluded entities, including everything inside them. @type {Set<string>} */
  #excluded = new Set();

  /** The entities in focus, or null when no focus rule applies. @type {?Set<Entity>} */
  #kept = null;

  /** Whether entities a macro generated are shown. @type {boolean} */
  #showGenerated;

  /** The access levels shown unless a rule says otherwise. @type {Set<string>} */
  #access;

  /** The entities rules excluded directly, not through a container. @type {Set<string>} */
  #excludedDirect = new Set();

  /** Per-entity relation overrides, in rule order. @type {Array<{ids: Set<string>, show: Set<string>, hide: Set<string>}>} */
  #relationOverrides = [];

  /** Per-entity access overrides, in rule order. @type {Array<{ids: Set<string>, show: Set<string>, hide: Set<string>}>} */
  #accessOverrides = [];

  /** The kept entities and their ancestors, built on first use. @type {?Set<string>} */
  #keptWithAncestors = null;

  /** How the focus reached each entity it keeps. @type {FocusReach} */
  reach;

  /** Relation kinds a focus followed, which are drawn whatever the filter says; null for every kind. @type {?Set<string>} */
  #drawn = new Set();

  /**
   * Create a context.
   *
   * @param {Graph} graph The graph being viewed.
   * @param {RecipeSettings} settings The recipe's settings.
   */
  constructor(graph, settings) {
    this.graph = graph;
    this.reach = new FocusReach(graph);
    this.enabledRelations = [...settings.relations];
    this.#showGenerated = settings.showGenerated;
    this.#access = new Set(settings.access);
  }

  /**
   * Choose how much of an entity's contents is shown.
   *
   * @param {Entity} entity The entity.
   * @param {string} mode "none", "scopes" (only namespaces and the like) or "all".
   */
  showChildren(entity, mode) {
    this.#children.set(entity.id, { mode, at: this.ruleIndex });
  }

  /**
   * How much of an entity's contents is shown. By default a scope shows the
   * scopes inside it and everything else is shown as a single box.
   *
   * @param {Entity} entity The entity.
   * @return {string} "none", "scopes" or "all".
   */
  childrenMode(entity) {
    return (
      this.#children.get(entity.id)?.mode ??
      (this.graph.kindClass(entity) === 'scope' ? 'scopes' : 'none')
    );
  }

  /**
   * How much of an entity's contents a rule asked for after the last focus,
   * when a focus applies. Rules from before a focus are about the view the
   * focus replaced; rules from after it open or close boxes within it.
   *
   * @param {Entity} entity The entity.
   * @return {?string} "none", "scopes" or "all", or null when no rule after
   * the focus says.
   */
  modeInFocus(entity) {
    const set = this.#children.get(entity.id);
    return set && set.at > this.#lastFocus ? set.mode : null;
  }

  /**
   * Exclude an entity and everything inside it.
   *
   * @param {Entity} entity The entity.
   */
  exclude(entity) {
    this.#excludedDirect.add(entity.id);
    this.#excluded.add(entity.id);
    for (const d of this.graph.descendantsOf(entity)) this.#excluded.add(d.id);
  }

  /**
   * Override which relation kinds count for some entities and what is inside
   * them.
   *
   * @param {Entity[]} entities The entities.
   * @param {string[]} show The kinds to draw whatever the settings say.
   * @param {string[]} hide The kinds not to draw whatever the settings say.
   */
  overrideRelations(entities, show, hide) {
    const ids = new Set();
    for (const e of entities) {
      ids.add(e.id);
      for (const d of this.graph.descendantsOf(e)) ids.add(d.id);
    }
    this.#relationOverrides.push({ ids, show: new Set(show), hide: new Set(hide) });
  }

  /**
   * Override which access levels show for the members of some entities.
   *
   * @param {Entity[]} entities The entities whose members are governed.
   * @param {string[]} show The levels to show whatever the settings say.
   * @param {string[]} hide The levels to hide whatever the settings say.
   */
  overrideAccess(entities, show, hide) {
    const ids = new Set();
    for (const e of entities) for (const d of this.graph.descendantsOf(e)) ids.add(d.id);
    this.#accessOverrides.push({ ids, show: new Set(show), hide: new Set(hide) });
  }

  /**
   * Whether a relation is drawn: its kind is switched on in the settings, or
   * an override for either end says so. Later overrides win.
   *
   * @param {Relation} relation The relation.
   * @return {boolean} True when the relation counts.
   */
  relationEnabled(relation) {
    let on = this.enabledRelations.includes(relation.kind) || this.#drawn === null || this.#drawn.has(relation.kind);
    for (const o of this.#relationOverrides) {
      if (!o.ids.has(relation.from) && !o.ids.has(relation.to)) continue;
      if (o.show.has(relation.kind)) on = true;
      if (o.hide.has(relation.kind)) on = false;
    }
    return on;
  }

  /**
   * Draw some relation kinds whatever the filter says, as a focus that
   * followed them asks. Overrides for an entity still apply.
   *
   * @param {?string[]} kinds The kinds, or null for every kind.
   */
  draw(kinds) {
    if (this.#drawn === null) return;
    if (kinds === null) this.#drawn = null;
    else for (const k of kinds) this.#drawn.add(k);
  }

  /**
   * Whether a member is hidden because of its access level. Entities with no
   * access level, such as namespaces, are never hidden this way.
   *
   * @param {Entity} entity The entity.
   * @return {boolean} True when its access level is hidden for it.
   */
  isAccessHidden(entity) {
    if (!entity.access) return false;
    let shown = this.#access.has(entity.access);
    for (const o of this.#accessOverrides) {
      if (!o.ids.has(entity.id)) continue;
      if (o.show.has(entity.access)) shown = true;
      if (o.hide.has(entity.access)) shown = false;
    }
    return !shown;
  }

  /**
   * Why an entity is not drawn, when something other than collapsing hides it.
   *
   * @param {Entity} entity The entity.
   * @return {?string} "excluded" for an entity a rule excluded, "inherited"
   * for one inside an excluded entity, "generated" for a generated entity that
   * is not shown, "access" for a member whose access level is hidden, or null.
   */
  hiddenReason(entity) {
    if (this.#excludedDirect.has(entity.id)) return 'excluded';
    if (this.#excluded.has(entity.id)) return 'inherited';
    if (!this.#showGenerated && entity.tags.includes('generated')) return 'generated';
    if (this.isAccessHidden(entity)) return 'access';
    return null;
  }

  /**
   * Whether an entity is excluded.
   *
   * @param {Entity} entity The entity.
   * @return {boolean} True when it, or something containing it, is excluded,
   * or it is generated and generated entities are hidden.
   */
  isExcluded(entity) {
    return (
      this.#excluded.has(entity.id) || (!this.#showGenerated && entity.tags.includes('generated'))
    );
  }

  /**
   * Add entities to the focus. Once anything is kept, only the kept entities
   * and their containers are shown.
   *
   * @param {Iterable<Entity>} entities The entities to keep.
   */
  keep(entities) {
    this.#kept ??= new Set();
    this.#lastFocus = Math.max(this.#lastFocus, this.ruleIndex);
    for (const e of entities) this.#kept.add(e);
    this.#keptWithAncestors = null;
  }

  /**
   * Whether any focus rule has applied.
   *
   * @return {boolean} True when the view is narrowed to a neighbourhood.
   */
  get focused() {
    return this.#kept !== null;
  }

  /**
   * Whether an entity is one of the focused neighbourhood.
   *
   * @param {Entity} entity The entity.
   * @return {boolean} True when it was kept; always true without a focus.
   */
  isKept(entity) {
    return this.#kept === null || this.#kept.has(entity);
  }

  /**
   * Whether an entity is shown under the current focus: it was kept, or it
   * contains something that was.
   *
   * @param {Entity} entity The entity.
   * @return {boolean} True when it is shown; always true without a focus.
   */
  shownInFocus(entity) {
    if (this.#kept === null) return true;
    if (this.#keptWithAncestors === null) {
      this.#keptWithAncestors = new Set();
      for (const e of this.#kept) {
        this.#keptWithAncestors.add(e.id);
        for (const a of this.graph.ancestorsOf(e)) this.#keptWithAncestors.add(a.id);
      }
    }
    return this.#keptWithAncestors.has(entity.id);
  }
}
