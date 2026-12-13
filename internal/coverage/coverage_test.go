package coverage

import (
	"reflect"
	"strings"
	"testing"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * lcov is a tracefile covering src/a.cpp: f on lines 3-7 is called twice,
 * with line 5 never run, and a lambda inside it on line 6. f's record is
 * LCOV 2's, with its end line, and its name has a comma.
 */
const lcov = `TN:
SF:/build/project/src/a.cpp
FN:3,7,f(std::map<int, int>)
FN:6,_ZZ1fvENKUlvE_clEv
FNDA:2,f(std::map<int, int>)
FNDA:0,_ZZ1fvENKUlvE_clEv
DA:3,2
DA:4,2
DA:5,0
DA:6,2
DA:7,2
BRDA:4,0,0,2
BRDA:4,0,1,-
end_of_record
SF:/build/project/other/a.cpp
DA:1,9
end_of_record
`

/**
 * gcovrJSON is the same coverage as gcovr writes it, with line 4 listed
 * twice, as gcovr does for a line in two functions. The ways out taken when
 * a call throws are left out of the branch counts.
 */
const gcovrJSON = `{"gcovr/format_version": "0.11", "files": [{"file": "src/a.cpp",
 "functions": [{"lineno": 3, "execution_count": 2}, {"lineno": 6, "execution_count": 0}],
 "lines": [
  {"line_number": 3, "count": 2, "branches": []},
  {"line_number": 4, "count": 1, "branches": [{"count": 2}, {"count": 0}, {"count": 0, "throw": true}]},
  {"line_number": 4, "count": 1, "branches": []},
  {"line_number": 5, "count": 0, "branches": []},
  {"line_number": 6, "count": 2, "branches": [{"count": 0, "throw": true}]},
  {"line_number": 7, "count": 2, "branches": []},
  {"line_number": 8, "count": 0, "gcovr/noncode": true, "branches": []}]}]}`

/**
 * fileGraph returns a graph with f defined on lines 3-7 of src/a.cpp, g in
 * a file the report does not cover, and h on lines 20-22 of src/a.cpp,
 * which the report has no lines for.
 *
 * @return The graph.
 */
func fileGraph() *graph.Graph {
	return &graph.Graph{Entities: []graph.Entity{
		{ID: "f", Def: &graph.Location{File: "src/a.cpp", Line: 3, EndLine: 7}},
		{ID: "g", Def: &graph.Location{File: "src/b.cpp", Line: 1, EndLine: 2}},
		{ID: "h", Def: &graph.Location{File: "src/a.cpp", Line: 20, EndLine: 22}},
		{ID: "type"},
	}}
}

/**
 * TestAttach checks reading both formats and attaching them: the same
 * coverage either way, the right file chosen among two of the same name,
 * and the three cases of a function: covered, in an uncovered file, and
 * never compiled into a test.
 */
func TestAttach(t *testing.T) {
	for _, src := range []string{lcov, gcovrJSON} {
		rep, err := Read(strings.NewReader(src))
		if err != nil {
			t.Fatal(err)
		}
		g := fileGraph()
		if n := Attach(g, rep); n != 2 {
			t.Errorf("%s: attached %d, want 2", rep.Format, n)
		}
		want := graph.Coverage{Lines: 5, Covered: 4, Calls: 2, Branches: 2, BranchesTaken: 1}
		if c := g.Entities[0].Coverage; c == nil || *c != want {
			t.Errorf("%s: f = %+v, want %+v", rep.Format, c, want)
		}
		if c := g.Entities[1].Coverage; c != nil {
			t.Errorf("%s: g in an uncovered file = %+v", rep.Format, c)
		}
		if c := g.Entities[2].Coverage; c == nil || *c != (graph.Coverage{}) {
			t.Errorf("%s: h, never compiled = %+v", rep.Format, c)
		}
		lines := [][2]int{{3, 2}, {4, 2}, {5, 0}, {6, 2}, {7, 2}}
		if g.Coverage == nil || !reflect.DeepEqual(g.Coverage.Lines["src/a.cpp"], lines) {
			t.Errorf("%s: lines = %+v", rep.Format, g.Coverage)
		}
		if b := g.Coverage.Branches["src/a.cpp"]; !reflect.DeepEqual(b, [][3]int{{4, 2, 1}}) {
			t.Errorf("%s: branches = %v", rep.Format, b)
		}
	}
}

/**
 * TestReadRejectsOtherFiles checks that a file in neither format is an
 * error, not an empty report.
 */
func TestReadRejectsOtherFiles(t *testing.T) {
	for _, src := range []string{"", "hello\nworld\n", `{"files": [`} {
		if _, err := Read(strings.NewReader(src)); err == nil {
			t.Errorf("Read(%q) succeeded", src)
		}
	}
}

/**
 * TestAttachNothing checks that a report about other files attaches nothing
 * and adds no line counts.
 */
func TestAttachNothing(t *testing.T) {
	rep, _ := Read(strings.NewReader("SF:/x/elsewhere.cpp\nDA:1,1\nend_of_record\n"))
	g := fileGraph()
	if n := Attach(g, rep); n != 0 || g.Coverage != nil {
		t.Errorf("attached %d, coverage %+v", n, g.Coverage)
	}
}
