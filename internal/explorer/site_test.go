package explorer

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * fixtureGraph reads the graph the clang adapter produced for the fixture.
 *
 * @param t The test.
 * @return The graph.
 */
func fixtureGraph(t *testing.T) *graph.Graph {
	t.Helper()
	f, err := os.Open(filepath.Join("web", "testdata", "fixture.graph.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	g, err := graph.Read(f)
	if err != nil {
		t.Fatal(err)
	}
	return g
}

/**
 * TestWriteSite checks the site's files, that they are portable to static
 * hosts, and that the scripts parse.
 *
 * @param t The test.
 */
func TestWriteSite(t *testing.T) {
	dir := t.TempDir()
	written, err := Write(dir, fixtureGraph(t), Options{DocBase: "../html"})
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"index.html", "explorer.js", "explorer.css", "graph.js", ".nojekyll",
		"vendor/cytoscape.min.js", "vendor/elk.bundled.js", "vendor/LICENSE-cytoscape.txt", "vendor/LICENSE-elkjs.md"} {
		if _, err := os.Stat(filepath.Join(dir, filepath.FromSlash(name))); err != nil {
			t.Errorf("missing %s", name)
		}
	}
	for _, p := range written {
		rel, _ := filepath.Rel(dir, p)
		for _, part := range strings.Split(filepath.ToSlash(rel), "/") {
			if strings.HasPrefix(part, "_") {
				t.Errorf("%s starts with an underscore, which GitHub Pages' Jekyll would drop", rel)
			}
		}
	}
	html, _ := os.ReadFile(filepath.Join(dir, "index.html"))
	for _, bad := range []string{"http://", "https://", "src=\"/", "href=\"/"} {
		if strings.Contains(string(html), bad) {
			t.Errorf("index.html has a non-relative URL (%s)", bad)
		}
	}
	graphJS, _ := os.ReadFile(filepath.Join(dir, "graph.js"))
	if !strings.HasPrefix(string(graphJS), "window.DOXYTHINGS_GRAPH = {") || !strings.Contains(string(graphJS), `"docBase":"../html/"`) {
		t.Errorf("graph.js is wrong:\n%.200s", graphJS)
	}
	if node, err := exec.LookPath("node"); err == nil {
		for _, f := range []string{"explorer.js", "graph.js"} {
			if out, err := exec.Command(node, "--check", filepath.Join(dir, f)).CombinedOutput(); err != nil {
				t.Errorf("node --check %s: %v\n%s", f, err, out)
			}
		}
	}
}

/**
 * TestWriteSources checks that the code is written as its own script, said
 * to be there in the configuration, and removed when the site is written
 * again without it.
 *
 * @param t The test.
 */
func TestWriteSources(t *testing.T) {
	dir := t.TempDir()
	src := map[string]string{"a.cpp": "int f() { return \"</script>\"[0]; }\n"}
	if _, err := Write(dir, fixtureGraph(t), Options{Sources: src}); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(dir, "sources.js"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(string(data), "window.DOXYTHINGS_SOURCES = {\"a.cpp\":") {
		t.Errorf("sources.js starts %.60q", data)
	}
	graphJS, _ := os.ReadFile(filepath.Join(dir, "graph.js"))
	if !strings.Contains(string(graphJS), `"sources":true`) {
		t.Error("the configuration does not say the code is there")
	}
	if _, err := Write(dir, fixtureGraph(t), Options{}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "sources.js")); !os.IsNotExist(err) {
		t.Error("an old sources.js was left beside a site without code")
	}
}
