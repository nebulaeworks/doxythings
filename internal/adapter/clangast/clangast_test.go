package clangast

import (
	"context"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"testing"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * fixtureGraph builds the graph of the hand-made C++ fixture, skipping the
 * test when clang++ is not installed.
 *
 * @param t The test.
 * @return The graph.
 */
func fixtureGraph(t *testing.T) *graph.Graph {
	t.Helper()
	if _, err := exec.LookPath("clang++"); err != nil {
		t.Skip("clang++ is not installed")
	}
	dir, err := filepath.Abs("../../../testdata/explorer/cpp")
	if err != nil {
		t.Fatal(err)
	}
	cc := CompileCommand{Directory: dir, File: filepath.Join(dir, "fixture.cpp"),
		Arguments: []string{"clang++", "-std=c++20", "-c", "fixture.cpp", "-o", "fixture.o"}}
	g, st := Build(context.Background(), []CompileCommand{cc}, DefaultConfig("shapes", dir))
	if st.Failed != 0 {
		t.Fatalf("clang failed: %v", st.Errors)
	}
	if err := g.Validate(); err != nil {
		t.Fatal(err)
	}
	return g
}

/**
 * describe renders every relation as "kind from -> to [detail] (certainty)"
 * using qualified names, for comparison in tests.
 *
 * @param g The graph.
 * @return The sorted descriptions.
 */
func describe(g *graph.Graph) []string {
	name := map[string]string{}
	for _, e := range g.Entities {
		name[e.ID] = e.QName
	}
	var out []string
	for _, r := range g.Relations {
		var d []string
		for k, v := range r.Detail {
			d = append(d, k+"="+v)
		}
		sort.Strings(d)
		s := r.Kind + " " + name[r.From] + " -> " + name[r.To]
		if len(d) > 0 {
			s += " [" + strings.Join(d, ",") + "]"
		}
		if r.Certainty != graph.Exact {
			s += " (" + r.Certainty + ")"
		}
		out = append(out, s)
	}
	sort.Strings(out)
	return out
}

/**
 * TestFixtureRelations checks every relation the adapter finds in the
 * fixture against the answer worked out by hand from fixture.cpp.
 *
 * Known limitation: a non-const member call on a standard-library member,
 * such as shapes_.push_back in Canvas::add, is seen as a read of the member,
 * not a write, because clang's JSON does not describe the standard library's
 * methods.
 *
 * @param t The test.
 */
func TestFixtureRelations(t *testing.T) {
	g := fixtureGraph(t)
	want := []string{
		"borrows shapes::Canvas::bind -> shapes::Shape [mode=reference,role=param]",
		"borrows shapes::Canvas::bound_ -> shapes::Shape [mode=pointer] (possible)",
		"borrows shapes::Canvas::observe -> shapes::Circle [mode=pointer,role=param] (possible)",
		"borrows shapes::Canvas::watched_ -> shapes::Circle [mode=pointer] (possible)",
		"borrows shapes::render -> shapes::Canvas [mode=reference,role=param]",
		"calls shapes::Canvas::total -> shapes::Circle::area [via=override] (possible)",
		"calls shapes::Canvas::total -> shapes::Shape::area",
		"calls shapes::demo -> shapes::Canvas::observe",
		"calls shapes::demo -> shapes::Circle::grow",
		"calls shapes::demo -> shapes::render",
		"calls shapes::demo -> shapes::twice",
		"calls shapes::makeCircle -> shapes::(anonymous)::bump",
		"calls shapes::render -> shapes::Canvas::add",
		"calls shapes::render -> shapes::Canvas::total",
		"calls shapes::render -> shapes::Label::text",
		"calls shapes::render -> shapes::makeCircle",
		"creates shapes::demo -> shapes::Canvas [via=value]",
		"creates shapes::demo -> shapes::Circle [via=new]",
		"creates shapes::demo -> shapes::Label [via=value]",
		"creates shapes::makeCircle -> shapes::Circle [via=make_unique]",
		"inherits shapes::Circle -> shapes::Shape [access=public]",
		"owns shapes::Canvas::label_ -> shapes::Label [mode=shared]",
		"owns shapes::Canvas::shapes_ -> shapes::Shape [container=std::vector,mode=unique]",
		"owns shapes::Canvas::title_ -> shapes::Label [mode=value]",
		"reads shapes::(anonymous)::bump -> shapes::(anonymous)::counter",
		"reads shapes::Canvas::add -> shapes::Canvas::shapes_",
		"reads shapes::Canvas::total -> shapes::Canvas::shapes_",
		"reads shapes::Circle::area -> shapes::Circle::radius_",
		"reads shapes::Circle::grow -> shapes::Circle::radius_",
		"reads shapes::Label::text -> shapes::Label::text_",
		"reads shapes::render -> shapes::(anonymous)::counter",
		"transfers shapes::Canvas::add -> shapes::Shape [kind=unique,via=param-value]",
		"transfers shapes::Canvas::setLabel -> shapes::Label [kind=shared,via=param-value]",
		"transfers shapes::makeCircle -> shapes::Shape [kind=unique,via=return]",
		"transfers shapes::render -> shapes::Label [kind=value,via=param-value]",
		"uses-type shapes::Canvas::add -> shapes::Shape [role=param]",
		"uses-type shapes::Canvas::bind -> shapes::Shape [role=param]",
		"uses-type shapes::Canvas::observe -> shapes::Circle [role=param]",
		"uses-type shapes::Canvas::setLabel -> shapes::Label [role=param]",
		"uses-type shapes::Canvas::total -> shapes::Shape [role=local]",
		"uses-type shapes::demo -> shapes::Canvas [role=local]",
		"uses-type shapes::demo -> shapes::Circle [role=local]",
		"uses-type shapes::makeCircle -> shapes::Shape [role=return]",
		"uses-type shapes::render -> shapes::Canvas [role=param]",
		"uses-type shapes::render -> shapes::Label [role=param]",
		"writes shapes::(anonymous)::bump -> shapes::(anonymous)::counter",
		"writes shapes::Canvas::bind -> shapes::Canvas::bound_",
		"writes shapes::Canvas::observe -> shapes::Canvas::watched_",
		"writes shapes::Canvas::setLabel -> shapes::Canvas::label_",
		"writes shapes::Circle::Circle -> shapes::Circle::radius_",
		"writes shapes::Circle::grow -> shapes::Circle::radius_",
		"writes shapes::Label::Label -> shapes::Label::text_",
	}
	got := describe(g)
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("relations differ\n got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

/**
 * TestFixtureEntities checks entity kinds, parents, access, linkage and
 * attributes for the interesting cases.
 *
 * @param t The test.
 */
func TestFixtureEntities(t *testing.T) {
	g := fixtureGraph(t)
	by := map[string]graph.Entity{}
	for _, e := range g.Entities {
		by[e.QName] = e
	}
	check := func(q, kind, access, linkage string, attrs ...string) {
		t.Helper()
		e, ok := by[q]
		if !ok {
			t.Errorf("missing entity %s", q)
			return
		}
		if e.Kind != kind || e.Access != access || e.Linkage != linkage {
			t.Errorf("%s: got kind=%s access=%s linkage=%s, want %s %s %s", q, e.Kind, e.Access, e.Linkage, kind, access, linkage)
		}
		for _, a := range attrs {
			if !e.Attrs[a] {
				t.Errorf("%s: missing attribute %s", q, a)
			}
		}
	}
	check("shapes", "namespace", "", "")
	check("shapes::(anonymous)", "namespace", "", "internal")
	check("shapes::Shape", "class", "", "", "abstract")
	check("shapes::Shape::area", "method", "public", "", "virtual", "pure", "const")
	check("shapes::Canvas::shapes_", "field", "private", "")
	check("shapes::(anonymous)::counter", "variable", "", "internal")
	check("shapes::(anonymous)::bump", "function", "", "internal")
	check("shapes::twice", "function-template", "", "", "template")
	for q, want := range map[string]string{"shapes::Canvas::shapes_": "std::vector<std::unique_ptr<Shape>>",
		"shapes::(anonymous)::counter": "int"} {
		if got := by[q].Sig; got != want {
			t.Errorf("%s: sig = %q, want %q", q, got, want)
		}
	}
	if by["shapes::Canvas::total"].Parent != "c:shapes::Canvas" {
		t.Errorf("Canvas::total parent = %q", by["shapes::Canvas::total"].Parent)
	}
}

/**
 * TestGeneratedEntities checks that an entity whose name a macro writes is
 * tagged generated, and that ordinary entities are not.
 *
 * @param t The test.
 */
func TestGeneratedEntities(t *testing.T) {
	g := fixtureGraph(t)
	for _, e := range g.Entities {
		generated := false
		for _, tag := range e.Tags {
			generated = generated || tag == "generated"
		}
		if want := e.QName == "shapes::generatedOne"; generated != want {
			t.Errorf("%s: generated tag is %v, want %v", e.QName, generated, want)
		}
	}
}
