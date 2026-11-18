package doctags

import (
	"strings"
	"testing"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/** tagXML is a small tag file with an overloaded constructor. */
const tagXML = `<?xml version='1.0'?>
<tagfile>
  <compound kind="file"><name>a.cpp</name><filename>a_8cpp.html</filename>
    <member kind="function"><name>skipped</name><anchorfile>a_8cpp.html</anchorfile><anchor>x</anchor><arglist>()</arglist></member>
  </compound>
  <compound kind="namespace"><name>ns</name><filename>namespacens.html</filename>
    <member kind="function"><name>free</name><anchorfile>namespacens.html</anchorfile><anchor>aFree</anchor><arglist>(int a)</arglist></member>
  </compound>
  <compound kind="class"><name>ns::Box</name><filename>classns_1_1Box.html</filename>
    <member kind="function"><name>Box</name><anchorfile>classns_1_1Box.html</anchorfile><anchor>aOne</anchor><arglist>()</arglist></member>
    <member kind="function"><name>Box</name><anchorfile>classns_1_1Box.html</anchorfile><anchor>aTwo</anchor><arglist>(std::map&lt; int, int &gt; m, int n)</arglist></member>
    <member kind="variable"><name>size_</name><anchorfile>classns_1_1Box.html</anchorfile><anchor>aSize</anchor><arglist></arglist></member>
  </compound>
</tagfile>`

/**
 * TestAttach checks that compounds, members and overloads are linked, and
 * that unknown entities and existing links are left alone.
 *
 * @param t The test.
 */
func TestAttach(t *testing.T) {
	ix, err := Read(strings.NewReader(tagXML))
	if err != nil {
		t.Fatal(err)
	}
	g := &graph.Graph{Entities: []graph.Entity{
		{ID: "n", Name: "ns", QName: "ns", Kind: "namespace"},
		{ID: "c", Name: "Box", QName: "ns::Box", Kind: "class", Parent: "n"},
		{ID: "c1", Name: "Box", QName: "ns::Box::Box", Kind: "constructor", Parent: "c", Sig: "void ()"},
		{ID: "c2", Name: "Box", QName: "ns::Box::Box", Kind: "constructor", Parent: "c", Sig: "void (std::map<int, int>, int)"},
		{ID: "f", Name: "size_", QName: "ns::Box::size_", Kind: "field", Parent: "c"},
		{ID: "fr", Name: "free", QName: "ns::free", Kind: "function", Parent: "n", Sig: "void (int)"},
		{ID: "u", Name: "unknown", QName: "ns::unknown", Kind: "function", Parent: "n"},
		{ID: "k", Name: "free", QName: "ns::other", Kind: "function", Parent: "n", Doc: &graph.Doc{Href: "mine.html"}},
	}}
	if n := ix.Attach(g); n != 6 {
		t.Errorf("linked %d entities, want 6", n)
	}
	want := map[string]string{
		"n": "namespacens.html", "c": "classns_1_1Box.html",
		"c1": "classns_1_1Box.html#aOne", "c2": "classns_1_1Box.html#aTwo",
		"f": "classns_1_1Box.html#aSize", "fr": "namespacens.html#aFree",
		"u": "", "k": "mine.html",
	}
	for _, e := range g.Entities {
		got := ""
		if e.Doc != nil {
			got = e.Doc.Href
		}
		if got != want[e.ID] {
			t.Errorf("%s: href %q, want %q", e.ID, got, want[e.ID])
		}
	}
}

/**
 * TestParamCount checks the parameter counting on nested commas.
 *
 * @param t The test.
 */
func TestParamCount(t *testing.T) {
	for in, want := range map[string]int{
		"()": 0, "( )": 0, "(int a)": 1, "(int a, int b) const": 2,
		"(std::map< int, int > m, f(a, b))": 2, "(void)": 0,
	} {
		if got := paramCount(in); got != want {
			t.Errorf("paramCount(%q) = %d, want %d", in, got, want)
		}
	}
}
