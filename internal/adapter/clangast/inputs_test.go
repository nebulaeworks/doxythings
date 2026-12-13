package clangast

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * multiProject copies the multi-unit fixture into a temporary directory, so
 * a test may change it, and returns the directory and its units.
 *
 * @param t The test.
 * @param files The units to compile, such as "square.cpp".
 * @return The project root and its compile commands.
 */
func multiProject(t *testing.T, files ...string) (string, []CompileCommand) {
	t.Helper()
	if _, err := exec.LookPath("clang++"); err != nil {
		t.Skip("clang++ is not installed")
	}
	dir := t.TempDir()
	src, err := filepath.Abs("../../../testdata/explorer/cpp/multi")
	if err != nil {
		t.Fatal(err)
	}
	entries, err := os.ReadDir(src)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		data, err := os.ReadFile(filepath.Join(src, e.Name()))
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, e.Name()), data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	var cmds []CompileCommand
	for _, f := range files {
		cmds = append(cmds, CompileCommand{Directory: dir, File: filepath.Join(dir, f),
			Arguments: []string{"clang++", "-std=c++20", "-c", f, "-o", f + ".o", "-MD", "-MF", f + ".d"}})
	}
	return dir, cmds
}

/**
 * encode writes a graph as its file would hold it.
 *
 * @param t The test.
 * @param g The graph.
 * @return The file's bytes.
 */
func encode(t *testing.T, g *graph.Graph) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := g.Write(&buf); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

/**
 * TestBuildIsDeterministic checks that the graph is the same whatever order
 * the units are listed in and however many run at once, so a committed
 * graph only changes when the code does.
 */
func TestBuildIsDeterministic(t *testing.T) {
	dir, cmds := multiProject(t, "square.cpp", "total.cpp")
	reversed := []CompileCommand{cmds[1], cmds[0]}
	var first []byte
	for i, run := range []struct {
		cmds []CompileCommand
		jobs int
	}{{cmds, 1}, {reversed, 1}, {cmds, 4}, {reversed, 4}} {
		cfg := DefaultConfig("multi", dir)
		cfg.Jobs = run.jobs
		g, st := Build(context.Background(), run.cmds, cfg)
		if st.Failed != 0 {
			t.Fatalf("clang failed: %v", st.Errors)
		}
		out := encode(t, g)
		if i == 0 {
			first = out
		} else if !bytes.Equal(out, first) {
			t.Fatalf("run %d differs from the first", i)
		}
	}
}

/**
 * TestDefinitions checks that a member function declared in a header and
 * defined in a source file is located at its declaration, with its
 * definition's lines recorded too.
 */
func TestDefinitions(t *testing.T) {
	dir, cmds := multiProject(t, "total.cpp", "square.cpp")
	g, _ := Build(context.Background(), cmds, DefaultConfig("multi", dir))
	for _, e := range g.Entities {
		if e.QName != "multi::Square::area" {
			continue
		}
		if e.Loc == nil || e.Loc.File != "shapes.h" {
			t.Errorf("area is located at %+v, want shapes.h", e.Loc)
		}
		want := graph.Location{File: "square.cpp", Line: 7, EndLine: 10}
		if e.Def == nil || *e.Def != want {
			t.Errorf("area is defined at %+v, want %+v", e.Def, want)
		}
		return
	}
	t.Fatal("no multi::Square::area")
}

/**
 * TestInputs checks the recorded inputs: every unit, every project file
 * read with its git blob id, and a fingerprint that Check accepts until a
 * header changes.
 */
func TestInputs(t *testing.T) {
	dir, cmds := multiProject(t, "square.cpp", "total.cpp")
	cfg := DefaultConfig("multi", dir)
	g, _ := Build(context.Background(), cmds, cfg)
	in := g.Inputs
	if in == nil || in.Incomplete() {
		t.Fatalf("inputs = %+v", in)
	}
	if got := sortedKeys(in.Units); !reflect.DeepEqual(got, []string{"square.cpp", "total.cpp"}) {
		t.Errorf("units = %v", got)
	}
	if got := sortedKeys(in.Files); !reflect.DeepEqual(got, []string{"shapes.h", "square.cpp", "total.cpp"}) {
		t.Errorf("files = %v", got)
	}
	header, _ := os.ReadFile(filepath.Join(dir, "shapes.h"))
	if in.Files["shapes.h"] != graph.BlobID(header) {
		t.Errorf("shapes.h is recorded as %s", in.Files["shapes.h"])
	}
	if in.Fingerprint != in.Digest() || !strings.HasPrefix(in.Fingerprint, "sha256:") {
		t.Errorf("fingerprint = %q", in.Fingerprint)
	}
	if why := Check(in, cmds, cfg); len(why) != 0 {
		t.Errorf("a fresh graph is stale: %v", why)
	}
	os.WriteFile(filepath.Join(dir, "shapes.h"), append(header, "\n// changed\n"...), 0o644)
	cmds = append(cmds, CompileCommand{Directory: dir, File: filepath.Join(dir, "broken.cpp"),
		Arguments: []string{"clang++", "-c", "broken.cpp"}})
	cmds[0].Arguments = append(cmds[0].Arguments, "-DNEW")
	want := []string{"broken.cpp is a new unit", "square.cpp is compiled with different options", "shapes.h has changed"}
	if why := Check(in, cmds, cfg); !reflect.DeepEqual(why, want) {
		t.Errorf("Check = %q, want %q", why, want)
	}
}

/**
 * TestUnitDigestIgnoresPlaces checks that a build configured in another
 * directory has the same unit digests.
 */
func TestUnitDigestIgnoresPlaces(t *testing.T) {
	cfg := DefaultConfig("x", "/src/a")
	at := func(root, build string) string {
		cfg.Root = root
		return UnitDigest(CompileCommand{Directory: build, File: root + "/x.cpp",
			Arguments: []string{"c++", "-I" + root + "/include", "-I" + build + "/gen", "-c", root + "/x.cpp"}}, cfg)
	}
	if at("/src/a", "/src/a/build") != at("/home/b/proj", "/tmp/out") {
		t.Error("the digest depends on where the project is")
	}
	if at("/src/a", "/src/a/build") == UnitDigest(CompileCommand{Directory: "/src/a/build", File: "/src/a/x.cpp",
		Arguments: []string{"c++", "-DX", "-c", "/src/a/x.cpp"}}, cfg) {
		t.Error("the digest ignores the options")
	}
}

/**
 * TestProblems checks that a unit with compile errors is reported, and that
 * what clang could read of it is still in the graph.
 */
func TestProblems(t *testing.T) {
	dir, cmds := multiProject(t, "square.cpp", "broken.cpp")
	g, st := Build(context.Background(), cmds, DefaultConfig("multi", dir))
	if st.Failed != 1 || !g.Inputs.Incomplete() {
		t.Fatalf("failed = %d, problems = %v", st.Failed, g.Inputs.Problems)
	}
	p := g.Inputs.Problems[0]
	if p.File != "broken.cpp" || !strings.Contains(p.Message, "missing") {
		t.Errorf("problem = %+v", p)
	}
	found := false
	for _, e := range g.Entities {
		found = found || e.QName == "multi::broken"
	}
	if !found {
		t.Error("the readable part of broken.cpp is missing")
	}
}

/**
 * TestParseDeps checks the reading of make-style dependency files.
 */
func TestParseDeps(t *testing.T) {
	got := parseDeps("out.o: a.cpp dir/with\\ space.h \\\n  b.h \\\r\n c$$.h\n")
	want := []string{"a.cpp", "dir/with space.h", "b.h", "c$.h"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("parseDeps = %q, want %q", got, want)
	}
}
