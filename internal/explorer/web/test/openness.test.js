import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphLoader } from '../src/model/GraphLoader.js';
import { ViewDeriver } from '../src/derive/ViewDeriver.js';
import { Openness } from '../src/derive/Openness.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { RecipeCodec } from '../src/recipe/RecipeCodec.js';
import { Store } from '../src/state/Store.js';
import { CommandBus } from '../src/state/CommandBus.js';
import { OpenCommand } from '../src/state/OpenCommand.js';
import { UmlNotation } from '../src/notation/UmlNotation.js';

// A small graph with a namespace that holds another namespace and a class.
const graph = GraphLoader.fromData({
  format: 'doxythings-graph',
  version: 1,
  language: 'c++',
  scopeSeparator: '::',
  entityKinds: {
    namespace: { class: 'scope', label: 'Namespace' },
    class: { class: 'type', label: 'Class' },
    field: { class: 'variable', label: 'Field' },
  },
  relationKinds: {},
  entities: [
    { id: 'n:a', name: 'a', qname: 'a', kind: 'namespace' },
    { id: 'n:a::b', name: 'b', qname: 'a::b', kind: 'namespace', parent: 'n:a' },
    { id: 'c:a::C', name: 'C', qname: 'a::C', kind: 'class', parent: 'n:a' },
    { id: 'c:a::b::D', name: 'D', qname: 'a::b::D', kind: 'class', parent: 'n:a::b' },
    { id: 'v:a::C::x', name: 'x', qname: 'a::C::x', kind: 'field', parent: 'c:a::C', access: 'private' },
  ],
  relations: [],
});

const session = () => {
  const store = new Store(graph, Recipe.empty());
  const bus = new CommandBus(store);
  const view = () => new ViewDeriver().derive(graph, store.recipe);
  return { store, bus, view };
};

test('a namespace with namespaces and more inside has three states', () => {
  const { view } = session();
  assert.deepEqual(Openness.states(graph.entity('n:a'), view(), graph), ['none', 'scopes', 'all']);
  assert.deepEqual(Openness.states(graph.entity('n:a::b'), view(), graph), ['none', 'all'], 'one with only a class has two');
  assert.deepEqual(Openness.states(graph.entity('v:a::C::x'), view(), graph), ['none'], 'a field has nothing to open');
});

test('double-clicking goes round closed, namespaces only, everything', () => {
  const { store, bus, view } = session();
  const a = () => view().node('n:a');
  assert.equal(Openness.of(a()), 'scopes', 'a namespace starts showing its namespaces');
  assert.ok(a().closedInside);
  const step = () => bus.execute(new OpenCommand('n:a', view(), Openness.next(a(), view(), graph)));
  step();
  assert.equal(Openness.of(a()), 'all');
  step();
  assert.equal(Openness.of(a()), 'none');
  step();
  assert.equal(Openness.of(a()), 'scopes');
  assert.equal(store.recipe.rules.length, 0, 'back where it started, with no rules left');
});

test('an outline rule saves and loads', () => {
  const { store, bus, view } = session();
  bus.execute(new OpenCommand('n:a', view(), 'none'));
  bus.execute(new OpenCommand('n:a', view(), 'scopes'));
  assert.equal(store.recipe.rules.length, 0, 'choosing the default leaves nothing to save');
  const r = Recipe.empty().withRule(new OpenCommand('n:a', view(), 'scopes').change(Recipe.empty(), graph).rules[0]);
  assert.deepEqual(RecipeCodec.decode(RecipeCodec.encode(r)).toJSON(), r.toJSON());
  assert.equal(r.rules[0].op, 'outline');
});

test('an open namespace with more inside has an ellipsis at its foot', () => {
  const notation = new UmlNotation(graph, (t) => t.length * 7);
  const { view } = session();
  const a = view().node('n:a');
  const figure = notation.figure(a, 300, 200);
  assert.ok(figure.texts.some((t) => t.text === '…'));
  assert.ok(notation.padding(a).bottom > UmlNotation.INSET, 'with room for it');
});
