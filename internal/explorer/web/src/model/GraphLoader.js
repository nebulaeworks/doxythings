import { Graph } from './Graph.js';

/**
 * The format and version of the graph file this viewer reads.
 *
 * @type {{format: string, version: number}}
 */
export const SUPPORTED = Object.freeze({ format: 'doxythings-graph', version: 1 });

/**
 * Reads a graph file, checks it, and builds the Graph. The file reaches the
 * page as a script that assigns a global (so it also loads from file://),
 * or as already-parsed JSON in tests.
 */
export class GraphLoader {
  /**
   * Build a graph from parsed graph-file contents.
   *
   * @param {object} data The parsed graph file.
   * @return {Graph} The graph.
   * @throws {Error} When the file is not a supported graph file, or its
   * entities and relations do not agree.
   */
  static fromData(data) {
    if (data?.format !== SUPPORTED.format || data?.version !== SUPPORTED.version) {
      throw new Error(`Unsupported graph file: ${data?.format} version ${data?.version}`);
    }
    const ids = new Set();
    for (const e of data.entities) {
      if (ids.has(e.id)) throw new Error(`Duplicate entity id ${e.id}`);
      ids.add(e.id);
    }
    for (const e of data.entities) {
      if (e.parent && !ids.has(e.parent)) throw new Error(`Entity ${e.qname} has a missing parent`);
    }
    for (const r of data.relations) {
      if (!ids.has(r.from) || !ids.has(r.to))
        throw new Error(`A ${r.kind} relation has a missing endpoint`);
    }
    return new Graph(data);
  }

  /**
   * Build the graph the page was given.
   *
   * @param {object} scope The global object holding DOXYTHINGS_GRAPH.
   * @return {Graph} The graph.
   * @throws {Error} When the page has no graph or it is not supported.
   */
  static fromGlobal(scope) {
    if (!scope.DOXYTHINGS_GRAPH) throw new Error('This page has no graph data');
    return GraphLoader.fromData(scope.DOXYTHINGS_GRAPH);
  }
}
