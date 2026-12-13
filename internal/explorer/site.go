package explorer

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * Options configure the site Write produces.
 */
type Options struct {
	/**
	 * DocBase is where the Doxygen output is, relative to the site's
	 * directory, such as "../html/". Entities with documentation then offer
	 * a "Show documentation" action. Empty means there is none.
	 */
	DocBase string
	/**
	 * Sources maps project files, by the paths the graph uses, to their
	 * text, for the code view. They are written to sources.js, which the
	 * page loads only when the code is first shown. Empty means the site
	 * has no code to show.
	 */
	Sources map[string]string
}

/**
 * Write writes the explorer site into a directory: the page, the bundled
 * script, the stylesheet, the vendored libraries with their licences, the
 * graph as a script that assigns a global (so the page loads from file://),
 * and the source files, when given, as another such script.
 * Every URL in the site is relative and no name starts with an underscore, so
 * it works under a project sub-path on GitHub Pages and GitLab Pages.
 *
 * @param dir The directory to write to; it is created if needed.
 * @param g The graph to explore.
 * @param opts The site's options.
 * @return The paths written, or an error.
 */
func Write(dir string, g *graph.Graph, opts Options) ([]string, error) {
	if err := g.Validate(); err != nil {
		return nil, err
	}
	script, err := Bundle(webFiles, "web/src", "main.js")
	if err != nil {
		return nil, err
	}
	data, err := graphScript(g, opts)
	if err != nil {
		return nil, err
	}
	files := map[string][]byte{
		"explorer.js": []byte(script),
		"graph.js":    data,
		".nojekyll":   {},
	}
	if len(opts.Sources) > 0 {
		src, err := json.Marshal(opts.Sources)
		if err != nil {
			return nil, err
		}
		files["sources.js"] = []byte(fmt.Sprintf("window.DOXYTHINGS_SOURCES = %s;\n", src))
	} else if err := os.Remove(filepath.Join(dir, "sources.js")); err != nil && !os.IsNotExist(err) {
		return nil, err // an old site's code must not be shown beside a new graph
	}
	for name, src := range map[string]string{"index.html": "web/index.html", "explorer.css": "web/style.css"} {
		if files[name], err = fs.ReadFile(webFiles, src); err != nil {
			return nil, err
		}
	}
	vendor, err := fs.ReadDir(webFiles, "web/vendor")
	if err != nil {
		return nil, err
	}
	for _, v := range vendor {
		if files["vendor/"+v.Name()], err = fs.ReadFile(webFiles, path.Join("web/vendor", v.Name())); err != nil {
			return nil, err
		}
	}
	var written []string
	for name, content := range files {
		target := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return nil, err
		}
		if err := os.WriteFile(target, content, 0o644); err != nil {
			return nil, err
		}
		written = append(written, target)
	}
	return written, nil
}

/**
 * graphScript renders the graph and the site's configuration as the script
 * graph.js.
 *
 * @param g The graph.
 * @param opts The site's options.
 * @return The script's text.
 */
func graphScript(g *graph.Graph, opts Options) ([]byte, error) {
	g.Sort()
	graphJSON, err := json.Marshal(g)
	if err != nil {
		return nil, err
	}
	base := strings.ReplaceAll(opts.DocBase, "\\", "/")
	if base != "" && !strings.HasSuffix(base, "/") {
		base += "/"
	}
	config, err := json.Marshal(map[string]any{"docBase": base, "sources": len(opts.Sources) > 0})
	if err != nil {
		return nil, err
	}
	return []byte(fmt.Sprintf("window.DOXYTHINGS_GRAPH = %s;\nwindow.DOXYTHINGS_CONFIG = %s;\n", graphJSON, config)), nil
}
