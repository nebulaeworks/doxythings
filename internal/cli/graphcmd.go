package cli

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/nebulaeworks/doxythings/internal/adapter/clangast"
)

/**
 * graphCommand reads a codebase and writes the code-explorer graph file.
 */
type graphCommand struct {
	/** from is the adapter to read the code with. */
	from string
	/** compileCommands is the path of compile_commands.json. */
	compileCommands string
	/** filter is the -ast-dump-filter text, normally the root namespace. */
	filter string
	/** root is the project's source directory. */
	root string
	/** clang is the clang++ executable. */
	clang string
	/** jobs is how many translation units to process at once. */
	jobs int
	/** out is where to write the graph; stdout when empty. */
	out string
}

/**
 * Name implements Command.
 */
func (*graphCommand) Name() string { return "graph" }

/**
 * Summary implements Command.
 */
func (*graphCommand) Summary() string {
	return "write the code-explorer graph file for a codebase"
}

/**
 * Flags implements Command.
 */
func (c *graphCommand) Flags(fs *flag.FlagSet) {
	fs.StringVar(&c.from, "from", "clang-ast", "adapter: clang-ast")
	fs.StringVar(&c.compileCommands, "compile-commands", "compile_commands.json", "the compilation database")
	fs.StringVar(&c.filter, "filter", "", "root namespace: only declarations whose name contains this are read (required)")
	fs.StringVar(&c.root, "root", ".", "the project's source directory; code outside it is ignored")
	fs.StringVar(&c.clang, "clang", "clang++", "the clang++ executable")
	fs.IntVar(&c.jobs, "jobs", 0, "translation units to process at once (default: CPU count)")
	fs.StringVar(&c.out, "o", "", "output file (default: standard output)")
}

/**
 * Run implements Command.
 */
func (c *graphCommand) Run(app *App, args []string) int {
	if c.from != "clang-ast" {
		app.Errorf("unknown adapter %q", c.from)
		return ExitError
	}
	if c.filter == "" {
		app.Errorf("--filter is required")
		return ExitError
	}
	root, err := filepath.Abs(c.root)
	if err != nil {
		app.Errorf("%v", err)
		return ExitError
	}
	cmds, err := clangast.LoadCompileCommands(c.compileCommands)
	if err != nil {
		app.Errorf("%v", err)
		return ExitError
	}
	var units []clangast.CompileCommand
	for _, cc := range cmds {
		f := cc.File
		if !filepath.IsAbs(f) {
			f = filepath.Join(cc.Directory, f)
		}
		if rel, err := filepath.Rel(root, f); err == nil && !strings.HasPrefix(rel, "..") {
			units = append(units, cc)
		}
	}
	cfg := clangast.DefaultConfig(c.filter, root)
	cfg.Clang, cfg.Jobs = c.clang, c.jobs
	g, st := clangast.Build(context.Background(), units, cfg)
	for _, msg := range st.Errors {
		fmt.Fprintln(app.Stderr, "warning:", msg)
	}
	fmt.Fprintf(app.Stderr, "%d units (%d failed), %d documents, %.1f MB of AST, %d entities, %d relations, %d unresolved calls, %s\n",
		st.Units, st.Failed, st.Documents, float64(st.Bytes)/1e6, len(g.Entities), len(g.Relations), st.Unresolved, st.Elapsed.Round(10e6))
	w := app.Stdout
	if c.out != "" {
		f, err := os.Create(c.out)
		if err != nil {
			app.Errorf("%v", err)
			return ExitError
		}
		defer f.Close()
		w = f
	}
	if err := g.Write(w); err != nil {
		app.Errorf("%v", err)
		return ExitError
	}
	return ExitOK
}
