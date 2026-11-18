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
