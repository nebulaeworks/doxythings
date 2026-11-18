package cli

import (
	"flag"
	"fmt"
	"os"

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
	written, err := explorer.Write(c.out, g, explorer.Options{DocBase: c.docs})
	if err != nil {
		app.Errorf("%v", err)
		return ExitError
	}
	fmt.Fprintf(app.Stdout, "wrote %d files to %s; open %s/index.html\n", len(written), c.out, c.out)
	return ExitOK
}
