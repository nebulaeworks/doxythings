package graph

import (
	"bytes"
	"strings"
	"testing"
)

/**
 * sample returns a small valid graph.
 *
 * @return A graph with a namespace, a class inside it and one relation.
 */
func sample() *Graph {
	return &Graph{
		Format: Format, Version: Version, Language: "c++", ScopeSeparator: "::",
		EntityKinds:   map[string]EntityKind{"namespace": {"scope", "Namespace"}, "class": {"type", "Class"}},
		RelationKinds: CoreRelationKinds(),
		Entities: []Entity{
			{ID: "c:ns", Name: "ns", QName: "ns", Kind: "namespace"},
			{ID: "c:ns::A", Name: "A", QName: "ns::A", Kind: "class", Parent: "c:ns"},
			{ID: "c:ns::B", Name: "B", QName: "ns::B", Kind: "class", Parent: "c:ns"},
		},
		Relations: []Relation{{Kind: "inherits", From: "c:ns::B", To: "c:ns::A", Weight: 1, Certainty: Exact}},
	}
}

/**
 * TestRoundTrip checks that a graph survives writing and reading.
 *
 * @param t The test.
 */
func TestRoundTrip(t *testing.T) {
	var buf bytes.Buffer
	if err := sample().Write(&buf); err != nil {
		t.Fatal(err)
	}
	g, err := Read(&buf)
	if err != nil {
		t.Fatal(err)
	}
	if len(g.Entities) != 3 || len(g.Relations) != 1 {
		t.Errorf("got %d entities, %d relations", len(g.Entities), len(g.Relations))
	}
}

/**
 * TestWriteIsDeterministic checks that entity order does not change the
 * output.
 *
 * @param t The test.
 */
func TestWriteIsDeterministic(t *testing.T) {
	a, b := sample(), sample()
	b.Entities[0], b.Entities[2] = b.Entities[2], b.Entities[0]
	var x, y bytes.Buffer
	if err := a.Write(&x); err != nil {
		t.Fatal(err)
	}
	if err := b.Write(&y); err != nil {
		t.Fatal(err)
	}
	if x.String() != y.String() {
		t.Error("output depends on input order")
	}
}

/**
 * TestValidateRejects checks each invariant the viewer relies on.
 *
 * @param t The test.
 */
func TestValidateRejects(t *testing.T) {
	cases := map[string]func(*Graph){
		"duplicate id":        func(g *Graph) { g.Entities[2].ID = "c:ns::A" },
		"missing parent":      func(g *Graph) { g.Entities[1].Parent = "c:nope" },
		"parent cycle":        func(g *Graph) { g.Entities[0].Parent = "c:ns::A" },
		"missing endpoint":    func(g *Graph) { g.Relations[0].To = "c:nope" },
		"undeclared kind":     func(g *Graph) { g.Entities[1].Kind = "widget" },
		"undeclared relation": func(g *Graph) { g.Relations[0].Kind = "likes" },
		"wrong version":       func(g *Graph) { g.Version = 99 },
	}
	for name, mutate := range cases {
		g := sample()
		mutate(g)
		if err := g.Validate(); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
}

/**
 * TestReadRejectsGarbage checks that malformed input is an error.
 *
 * @param t The test.
 */
func TestReadRejectsGarbage(t *testing.T) {
	if _, err := Read(strings.NewReader("not json")); err == nil {
		t.Error("expected an error")
	}
}

/**
 * TestSortTellsDetailApart checks that relations differing only in their
 * detail or sites are written in the same order whatever order they were
 * found in.
 */
func TestSortTellsDetailApart(t *testing.T) {
	rel := func(role string, line int) Relation {
		return Relation{Kind: "uses-type", From: "c:ns::B", To: "c:ns::A", Weight: 1, Certainty: Exact,
			Detail: map[string]string{"role": role}, Sites: []Site{{File: "b.h", Line: line}}}
	}
	write := func(rels ...Relation) string {
		g := sample()
		g.Relations = rels
		var buf bytes.Buffer
		if err := g.Write(&buf); err != nil {
			t.Fatal(err)
		}
		return buf.String()
	}
	a, b, c := rel("return", 3), rel("local", 9), rel("local", 4)
	if write(a, b, c) != write(c, b, a) || write(b, a, c) != write(a, c, b) {
		t.Error("the order depends on the order the relations were found in")
	}
}

/**
 * TestBlobID checks that BlobID agrees with git hash-object.
 */
func TestBlobID(t *testing.T) {
	// git hash-object of "hello\n".
	if got := BlobID([]byte("hello\n")); got != "ce013625030ba8dba906f756967f9e9ca394464a" {
		t.Errorf("BlobID = %s", got)
	}
}
