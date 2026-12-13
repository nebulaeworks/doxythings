package cli

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"

	"github.com/nebulaeworks/doxythings/internal/coverage"
	"github.com/nebulaeworks/doxythings/internal/doctags"
	"github.com/nebulaeworks/doxythings/internal/explorer"
	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * exploreCommand writes the code explorer site for a graph file.
 */
type exploreCommand struct {
	/** graphPath is the graph file to explore. */
	graphPath string
	/** out is the directory to write the site to. */
	out string
	/** tagfile is Doxygen's tag file, used to link entities to their pages. */
	tagfile string
	/** docs is where the Doxygen output is, relative to the site. */
	docs string
	/** sources is the project's source directory, to show functions' code. */
	sources string
	/** coverage is a test coverage report, LCOV or gcovr JSON. */
	coverage string
}

/**
 * Name implements Command.
 */
func (*exploreCommand) Name() string { return "explore" }

/**
 * Summary implements Command.
 */
func (*exploreCommand) Summary() string {
	return "write the interactive code explorer site for a graph file"
}

/**
 * Flags implements Command.
 */
func (c *exploreCommand) Flags(fs *flag.FlagSet) {
	fs.StringVar(&c.graphPath, "graph", "graph.json", "the graph file, from doxythings graph")
	fs.StringVar(&c.out, "o", "explorer", "the directory to write the site to")
	fs.StringVar(&c.tagfile, "tagfile", "", "Doxygen's tag file (GENERATE_TAGFILE), to link entities to their documentation pages")
	fs.StringVar(&c.docs, "docs", "", "the Doxygen HTML directory relative to the site, e.g. ../html (enables Show documentation)")
	fs.StringVar(&c.sources, "sources", "", "the project's source directory, the graph's root: puts functions' code in the site (enables View code)")
	fs.StringVar(&c.coverage, "coverage", "", "a test coverage report, LCOV or gcovr JSON; if it is missing the site is built without coverage")
}

/**
 * Run implements Command.
 */
func (c *exploreCommand) Run(app *App, args []string) int {
	f, err := os.Open(c.graphPath)
	if err != nil {
		app.Errorf("%v", err)
		return ExitError
	}
	defer f.Close()
	g, err := graph.Read(f)
	if err != nil {
		app.Errorf("%v", err)
		return ExitError
	}
	if c.tagfile != "" {
		tf, err := os.Open(c.tagfile)
		if err != nil {
			app.Errorf("%v", err)
			return ExitError
		}
		defer tf.Close()
		ix, err := doctags.Read(tf)
		if err != nil {
			app.Errorf("%s: %v", c.tagfile, err)
			return ExitError
		}
		fmt.Fprintf(app.Stdout, "linked %d of %d entities to their documentation\n", ix.Attach(g), len(g.Entities))
		if c.docs == "" {
			app.Errorf("note: --docs is not set, so the links cannot be opened from the explorer")
		}
	}
	if g.Inputs.Incomplete() {
		app.Errorf("warning: the graph is incomplete: %d units had errors when it was built", len(g.Inputs.Problems))
	}
	if c.coverage != "" {
		c.attachCoverage(app, g)
	}
	opts := explorer.Options{DocBase: c.docs}
	if c.sources != "" {
		opts.Sources = readSources(app, c.sources, g)
	}
	written, err := explorer.Write(c.out, g, opts)
	if err != nil {
		app.Errorf("%v", err)
		return ExitError
	}
	fmt.Fprintf(app.Stdout, "wrote %d files to %s; open %s/index.html\n", len(written), c.out, c.out)
	return ExitOK
}

/**
 * attachCoverage reads the coverage report and attaches it to the graph. A
 * report that is missing or unreadable is not an error: coverage is often
 * switched off, and the site is still useful without it.
 *
 * @param app The application, for messages.
 * @param g The graph.
 */
func (c *exploreCommand) attachCoverage(app *App, g *graph.Graph) {
	f, err := os.Open(c.coverage)
	if err != nil {
		app.Errorf("note: no coverage report at %s, so the explorer has no coverage", c.coverage)
		return
	}
	defer f.Close()
	rep, err := coverage.Read(f)
	if err != nil {
		app.Errorf("warning: %s: %v; the explorer has no coverage", c.coverage, err)
		return
	}
	n := coverage.Attach(g, rep)
	if n == 0 {
		app.Errorf("warning: %s covers none of the graph's functions; do its paths match the graph's?", c.coverage)
		return
	}
	fmt.Fprintf(app.Stdout, "attached coverage to %d functions\n", n)
}

/**
 * readSources reads the files the graph's functions are defined in.
 *
 * @param app The application, for messages.
 * @param root The project's source directory.
 * @param g The graph.
 * @return The files' text by graph path.
 */
func readSources(app *App, root string, g *graph.Graph) map[string]string {
	out := map[string]string{}
	missing := 0
	for _, e := range g.Entities {
		if e.Def == nil {
			continue
		}
		if _, done := out[e.Def.File]; done {
			continue
		}
		data, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(e.Def.File)))
		if err != nil {
			missing++
			out[e.Def.File] = ""
			continue
		}
		out[e.Def.File] = string(data)
	}
	for f, text := range out {
		if text == "" {
			delete(out, f)
		}
	}
	if missing > 0 {
		app.Errorf("warning: %d source files were not found under %s; is it the graph's root?", missing, root)
	}
	return out
}
