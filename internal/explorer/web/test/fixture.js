import { readFileSync } from 'node:fs';
import { GraphLoader } from '../src/model/GraphLoader.js';

/**
 * Load the graph the clang adapter produced for the hand-made C++ fixture.
 *
 * @return {Graph} A fresh graph.
 */
export function fixtureGraph() {
  const path = new URL('../testdata/fixture.graph.json', import.meta.url);
  return GraphLoader.fromData(JSON.parse(readFileSync(path, 'utf8')));
}

/**
 * Find an entity by qualified name, failing the test when it is missing.
 *
 * @param {Graph} graph The graph.
 * @param {string} qname The qualified name.
 * @return {Entity} The entity.
 */
export function byName(graph, qname) {
  const e = graph.entities.find((x) => x.qname === qname);
  if (!e) throw new Error(`no entity ${qname}`);
  return e;
}
