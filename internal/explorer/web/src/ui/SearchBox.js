import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { EntitySearch } from '../model/EntitySearch.js';

/**
 * The search box: it lists matching entities as the user types, takes the
 * arrow keys and Enter, and says so when nothing matches.
 */
export class SearchBox extends Component {
  /** Finds entities. @type {EntitySearch} */
  #search;

  /** Called with the id of the entity the user picks. @type {function(string): void} */
  #pick;

  /** The text field. @type {HTMLInputElement} */
  #input;

  /** The list of matches. @type {HTMLElement} */
  #list;

  /** The matches currently listed. @type {Entity[]} */
  #matches = [];

  /** Which listed match is highlighted, or -1. @type {number} */
  #active = -1;

  /**
   * Create the search box.
   *
   * @param {HTMLElement} root The element to draw in.
   * @param {Store} store The application state.
   * @param {CommandBus} bus Carries out the user's actions.
   * @param {function(string): void} pick Called with the id of the entity the
   * user picks.
   */
  constructor(root, store, bus, pick) {
    super(root, store, bus);
    this.#search = new EntitySearch(store.graph);
    this.#pick = pick;
  }

  /**
   * Draw the box. The search does not depend on the recipe or selection.
   */
  render() {
    Dom.clear(this.root);
    this.#input = Dom.el('input', {
      type: 'search',
      placeholder: 'Find an entity…',
      attrs: {
        'aria-label': 'Find an entity',
        role: 'combobox',
        'aria-expanded': 'false',
        autocomplete: 'off',
      },
      on: {
        input: () => this.#update(),
        keydown: (e) => this.#key(e),
        blur: () => setTimeout(() => this.#close(), 150),
        focus: () => this.#update(),
      },
    });
    this.#list = Dom.el('ul', { class: 'search-results', attrs: { role: 'listbox' }, hidden: true });
    this.root.append(this.#input, this.#list);
  }

  /**
   * Nothing to do: the search ignores state changes.
   */
  update() {}

  /**
   * List the matches for the text in the box.
   */
  #update() {
    const text = this.#input.value;
    this.#matches = this.#search.find(text);
    this.#active = this.#matches.length > 0 ? 0 : -1;
    Dom.clear(this.#list);
    if (text.trim() === '') return this.#close();
    if (this.#matches.length === 0) {
      this.#list.append(Dom.el('li', { class: 'none', text: `No entity matches "${text.trim()}"` }));
    }
    this.#matches.forEach((entity, i) => {
      const graph = this.store.graph;
      this.#list.append(
        Dom.el(
          'li',
          {
            class: i === this.#active ? 'active' : '',
            attrs: { role: 'option' },
            on: { mousedown: (e) => (e.preventDefault(), this.#choose(i)) },
          },
          Dom.el('span', { class: 'kind', text: graph.kindLabel(entity) }),
          Dom.el('span', { class: 'qname', text: entity.qname + entity.signature }),
        ),
      );
    });
    this.#list.hidden = false;
    this.#input.setAttribute('aria-expanded', 'true');
  }

  /**
   * Hide the list.
   */
  #close() {
    this.#list.hidden = true;
    this.#input.setAttribute('aria-expanded', 'false');
  }

  /**
   * Highlight a listed match.
   *
   * @param {number} index Which one.
   */
  #highlight(index) {
    this.#active = index;
    [...this.#list.children].forEach((li, i) => li.classList.toggle('active', i === index));
  }

  /**
   * Handle the arrow keys, Enter and Escape.
   *
   * @param {KeyboardEvent} event The key event.
   */
  #key(event) {
    const n = this.#matches.length;
    if (event.key === 'ArrowDown' && n > 0) {
      event.preventDefault();
      this.#highlight((this.#active + 1) % n);
    } else if (event.key === 'ArrowUp' && n > 0) {
      event.preventDefault();
      this.#highlight((this.#active - 1 + n) % n);
    } else if (event.key === 'Enter' && this.#active >= 0) {
      event.preventDefault();
      this.#choose(this.#active);
    } else if (event.key === 'Escape') {
      this.#close();
      this.#input.blur();
    }
  }

  /**
   * Reveal the chosen entity and clear the box.
   *
   * @param {number} index Which listed match was chosen.
   */
  #choose(index) {
    const entity = this.#matches[index];
    if (!entity) return;
    this.#input.value = '';
    this.#close();
    this.#input.blur();
    this.#pick(entity.id);
  }
}
