package cli

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/nebulaeworks/doxythings/internal/adapter/clangast"
	"github.com/nebulaeworks/doxythings/internal/graph"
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
	/** keepGoing writes the graph even when some units could not be read. */
	keepGoing bool
	/** check compares the graph at out with the code instead of building it. */
	check bool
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
	fs.BoolVar(&c.keepGoing, "keep-going", false, "write the graph even if some units have errors; it is marked incomplete")
	fs.BoolVar(&c.check, "check", false, "don't build: say whether the graph at -o is up to date with the code (exit 1 if not)")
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
	if len(units) == 0 {
		app.Errorf("%s has no C++ units under %s", c.compileCommands, root)
		return ExitError
	}
	cfg := clangast.DefaultConfig(c.filter, root)
	cfg.Clang, cfg.Jobs = c.clang, c.jobs
	if c.check {
		return c.runCheck(app, units, cfg)
	}
	g, st := clangast.Build(context.Background(), units, cfg)
	for _, msg := range st.Errors {
		fmt.Fprintln(app.Stderr, "error:", msg)
	}
	fmt.Fprintf(app.Stderr, "%d units (%d failed), %d documents, %.1f MB of AST, %d entities, %d relations, %d unresolved calls, %s\n",
		st.Units, st.Failed, st.Documents, float64(st.Bytes)/1e6, len(g.Entities), len(g.Relations), st.Unresolved, st.Elapsed.Round(10e6))
	if st.Failed > 0 && !c.keepGoing {
		app.Errorf("%s errors, so the graph would be incomplete; it was not written (use --keep-going to write it anyway)", unitCount(st.Failed, "has", "have"))
		return ExitError
	}
	if st.Failed > 0 {
		fmt.Fprintf(app.Stderr, "warning: the graph is incomplete: %s errors\n", unitCount(st.Failed, "has", "have"))
	}
	if c.out == "" {
		if err := g.Write(app.Stdout); err != nil {
			app.Errorf("%v", err)
			return ExitError
		}
		return ExitOK
	}
	if err := writeAtomically(c.out, g); err != nil {
		app.Errorf("%v", err)
		return ExitError
	}
	return ExitOK
}

/**
 * runCheck reports whether the graph at c.out is up to date with the code,
 * without building it.
 *
 * @param app The application.
 * @param units The project's translation units.
 * @param cfg The adapter configuration.
 * @return ExitOK when it is up to date, ExitProblems when it is not, or
 * ExitError when it cannot be read.
 */
func (c *graphCommand) runCheck(app *App, units []clangast.CompileCommand, cfg *clangast.Config) int {
	if c.out == "" {
		app.Errorf("--check needs -o, the graph to check")
		return ExitError
	}
	f, err := os.Open(c.out)
	if err != nil {
		app.Errorf("%v", err)
		return ExitError
	}
	defer f.Close()
	g, err := graph.Read(f)
	if err != nil {
		app.Errorf("%s: %v", c.out, err)
		return ExitError
	}
	why := clangast.Check(g.Inputs, units, cfg)
	if g.Inputs.Incomplete() {
		why = append([]string{"the graph is incomplete: " + unitCount(len(g.Inputs.Problems), "had", "had") + " errors"}, why...)
	}
	if len(why) == 0 {
		fmt.Fprintf(app.Stdout, "%s is up to date\n", c.out)
		return ExitOK
	}
	fmt.Fprintf(app.Stdout, "%s is out of date:\n", c.out)
	const most = 20
	for i, w := range why {
		if i == most {
			fmt.Fprintf(app.Stdout, "  and %d more\n", len(why)-most)
			break
		}
		fmt.Fprintf(app.Stdout, "  %s\n", w)
	}
	return ExitProblems
}

/**
 * writeAtomically writes a graph to a temporary file beside path and renames
 * it into place, so a failed write never leaves a truncated graph.
 *
 * @param path The graph file.
 * @param g The graph.
 * @return Any error.
 */
func writeAtomically(path string, g *graph.Graph) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err := g.Write(tmp); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tmp.Name(), 0o644); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

/**
 * unitCount says how many translation units do something, e.g. "1 unit has".
 *
 * @param n The number of units.
 * @param one The verb for one unit.
 * @param many The verb for several.
 * @return The phrase.
 */
func unitCount(n int, one, many string) string {
	if n == 1 {
		return "1 unit " + one
	}
	return fmt.Sprintf("%d units %s", n, many)
}
