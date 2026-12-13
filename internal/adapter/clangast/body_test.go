package clangast

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * flowGraph builds the graph of the control-flow fixture.
 *
 * @param t The test.
 * @return The graph and the fixture's source.
 */
func flowGraph(t *testing.T) (*graph.Graph, []byte) {
	t.Helper()
	if _, err := exec.LookPath("clang++"); err != nil {
		t.Skip("clang++ is not installed")
	}
	dir, err := filepath.Abs("../../../testdata/explorer/cpp")
	if err != nil {
		t.Fatal(err)
	}
	src, err := os.ReadFile(filepath.Join(dir, "flow.cpp"))
	if err != nil {
		t.Fatal(err)
	}
	cc := CompileCommand{Directory: dir, File: filepath.Join(dir, "flow.cpp"),
		Arguments: []string{"clang++", "-std=c++20", "-c", "flow.cpp"}}
	g, st := Build(context.Background(), []CompileCommand{cc}, DefaultConfig("flow", dir))
	if st.Failed != 0 {
		t.Fatalf("clang failed: %v", st.Errors)
	}
	return g, src
}

/**
 * entity finds an entity by qualified name.
 *
 * @param t The test.
 * @param g The graph.
 * @param qname The name.
 * @return The entity.
 */
func entity(t *testing.T, g *graph.Graph, qname string) graph.Entity {
	t.Helper()
	for _, e := range g.Entities {
		if e.QName == qname {
			return e
		}
	}
	t.Fatalf("no %s", qname)
	return graph.Entity{}
}

/**
 * render writes flow steps as indented lines of "kind: text", taking each
 * step's text from the source as the viewer will.
 *
 * @param src The source file.
 * @param base The offset of the start of the definition's first line.
 * @param steps The steps.
 * @param indent The indentation.
 * @param out Where to write.
 */
func render(src []byte, base int, steps []graph.FlowStep, indent string, out *strings.Builder) {
	for _, s := range steps {
		text := ""
		if len(s.Span) == 2 {
			text = strings.Join(strings.Fields(string(src[base+s.Span[0]:base+s.Span[1]])), " ")
		}
		out.WriteString(indent + s.Kind + ": " + text + "\n")
		render(src, base, s.Body, indent+"  ", out)
		if s.Else != nil {
			out.WriteString(indent + "else\n")
			render(src, base, s.Else, indent+"  ", out)
		}
		render(src, base, s.Cases, indent+"  ", out)
	}
}

/**
 * lineStart returns the offset of the start of a 1-based line.
 *
 * @param src The source.
 * @param line The line.
 * @return The offset.
 */
func lineStart(src []byte, line int) int {
	off := 0
	for l := 1; l < line; l++ {
		off += strings.IndexByte(string(src[off:]), '\n') + 1
	}
	return off
}

/**
 * TestFlow checks the control flow of a function using every kind of
 * statement, as the viewer will read it. Clang's range for an expression
 * statement stops before its semicolon; a declaration's includes it.
 */
func TestFlow(t *testing.T) {
	g, src := flowGraph(t)
	e := entity(t, g, "flow::every")
	var out strings.Builder
	render(src, lineStart(src, e.Def.Line), e.Flow, "", &out)
	want := `if: if (int y = g(x); y > 2)
  do: x = 1
else
  if: if (x)
    do: x = 2
  else
    do: x = 3
for: for (int i = 0; i < x; ++i)
  if: if (i == 3)
    continue: continue
  if: if (i == 4)
    break: break
do: int a[3] = {1, 2, 3};
range: for (int v : a)
  do: x += v
while: while (x > 0 && x < 9)
  do: --x
dowhile: while (x < 3)
  do: x++
switch: switch (x)
  case: case 1: case 2:
    do: x = 5
    break: break
  case: case 3:
    do: x = 6
  case: default:
    return: return 0
try: try
  do: g(1)
  catch: catch (int e)
    throw: throw
  catch: catch (...)
do: auto twice = [&](int z) { if (z) return 1; return 2; };
return: return x ? twice(x) : 0
`
	if got := out.String(); got != want {
		t.Errorf("flow:\n%s\nwant:\n%s", got, want)
	}
}

/**
 * TestMetrics checks complexity and nesting: the lambda is left out, an
 * else-if is not deeper, a macro counts as written, and a function with no
 * decisions has complexity 1.
 */
func TestMetrics(t *testing.T) {
	g, _ := flowGraph(t)
	// 15 decisions: if, else if, for, its 2 ifs, range for, while, &&, do,
	// case 1, case 2, case 3, 2 catches and ?:.
	if m := entity(t, g, "flow::every").Metrics; m == nil || *m != (graph.Metrics{Complexity: 16, Depth: 2}) {
		t.Errorf("every: %+v", m)
	}
	if m := entity(t, g, "flow::checked").Metrics; m == nil || *m != (graph.Metrics{Complexity: 2, Depth: 1}) {
		t.Errorf("checked, whose macros are one statement each: %+v", m)
	}
	if m := entity(t, g, "flow::straight").Metrics; m == nil || *m != (graph.Metrics{Complexity: 1, Depth: 0}) {
		t.Errorf("straight: %+v", m)
	}
}

/**
 * TestFlowOfMacros checks that statements from macro expansions are shown
 * as written, not as the loops and branches they expand to.
 */
func TestFlowOfMacros(t *testing.T) {
	g, src := flowGraph(t)
	e := entity(t, g, "flow::checked")
	var out strings.Builder
	render(src, lineStart(src, e.Def.Line), e.Flow, "", &out)
	want := `do: CHECK(x > 0); CHECK(x < 9)
if: if (x == 3)
  return: return 1
return: return 0
`
	if got := out.String(); got != want {
		t.Errorf("flow:\n%s\nwant:\n%s", got, want)
	}
}

/**
 * TestMacroEnd checks finding the end of a macro's use.
 */
func TestMacroEnd(t *testing.T) {
	for _, c := range []struct {
		src  string
		want string
	}{
		{"CHECK(x < 9); y", "CHECK(x < 9)"},
		{"LOG (\"a)\", f(')')) + 1", "LOG (\"a)\", f(')'))"},
		{"EMPTY; z", "EMPTY"},
		{"OPEN(never", "OPEN"},
	} {
		if got := c.src[:macroEnd([]byte(c.src), 0)]; got != c.want {
			t.Errorf("macroEnd(%q) = %q, want %q", c.src, got, c.want)
		}
	}
}
