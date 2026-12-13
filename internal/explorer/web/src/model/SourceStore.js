import { SourceText } from './SourceText.js';

/**
 * The source files a site was built with, for the code view. They come in
 * their own script, sources.js, which is loaded the first time code is
 * shown: a script that assigns a global loads from file:// as well as from
 * a server, and a site opened only to look at the picture never loads it.
 */
export class SourceStore {
  /** Whether the site was built with its source. @type {boolean} */
  available;

  /** Loads the script and resolves with the files by path, or null. @type {function(): Promise<?Object<string, string>>} */
  #load;

  /** The files by path, once loaded. @type {?Promise<?Object<string, string>>} */
  #files = null;

  /** The files read so far, by path. @type {Map<string, SourceText>} */
  #texts = new Map();

  /**
   * Create the store.
   *
   * @param {boolean} available Whether the site was built with its source.
   * @param {function(): Promise<?Object<string, string>>} load Loads the
   * files, resolving with them by path, or with null when they cannot be
   * loaded.
   */
  constructor(available, load) {
    this.available = available;
    this.#load = load;
  }

  /**
   * A store that loads sources.js beside the page.
   *
   * @param {Document} doc The page.
   * @param {Window} win The window the script assigns the files to.
   * @param {boolean} available Whether the site was built with its source.
   * @return {SourceStore} The store.
   */
  static forPage(doc, win, available) {
    return new SourceStore(
      available,
      () =>
        new Promise((resolve) => {
          if (win.DOXYTHINGS_SOURCES) return resolve(win.DOXYTHINGS_SOURCES);
          const script = doc.createElement('script');
          script.src = 'sources.js';
          script.onload = () => resolve(win.DOXYTHINGS_SOURCES ?? null);
          script.onerror = () => resolve(null);
          doc.head.append(script);
        }),
    );
  }

  /**
   * The text of a file.
   *
   * @param {string} path The file, as the graph names it.
   * @return {Promise<?SourceText>} The text, or null when the site has no
   * source or not this file.
   */
  async file(path) {
    if (!this.available) return null;
    this.#files ??= this.#load();
    const files = await this.#files;
    const text = files?.[path];
    if (typeof text !== 'string') return null;
    if (!this.#texts.has(path)) this.#texts.set(path, new SourceText(text));
    return this.#texts.get(path);
  }
}
