package clangast

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * Config configures the clang adapter.
 */
type Config struct {
	/** Clang is the clang++ executable; "clang++" when empty. */
	Clang string
	/**
	 * Filter is passed to -ast-dump-filter: only declarations whose
	 * qualified name contains it are dumped. It should be the project's
	 * root namespace.
	 */
	Filter string
	/** Root is the project's source directory; code outside it is ignored. */
	Root string
	/** Ownership says which library types express ownership. */
	Ownership OwnershipConfig
	/** Jobs is how many translation units run at once; the CPU count when 0. */
	Jobs int
	/** ExtraArgs are added to every clang command line. */
	ExtraArgs []string
}

/**
 * DefaultConfig returns a configuration with the standard library's
 * ownership types.
 *
 * @param filter The -ast-dump-filter text, normally the root namespace.
 * @param root The project's source directory.
 * @return The configuration.
 */
func DefaultConfig(filter, root string) *Config {
	return &Config{Filter: filter, Root: root, Ownership: DefaultOwnership()}
}

/**
 * CompileCommand is one entry of compile_commands.json.
 */
type CompileCommand struct {
	/** Directory is the working directory of the compilation. */
	Directory string `json:"directory"`
	/** File is the translation unit's source file. */
	File string `json:"file"`
	/** Command is the shell command line, when Arguments is empty. */
	Command string `json:"command"`
	/** Arguments is the argument vector, preferred over Command. */
	Arguments []string `json:"arguments"`
}

/**
 * Stats reports what a run did, for measuring the approach.
 */
type Stats struct {
	/** Units is how many translation units were attempted. */
	Units int
	/** Failed is how many could not be read completely; see Errors. */
	Failed int
	/** Bytes is the total JSON read from clang. */
	Bytes int64
	/** Documents is the number of top-level AST documents read. */
	Documents int
	/** Unresolved is how many distinct call sites clang could not resolve (dependent code). */
	Unresolved int
	/** Elapsed is the wall-clock time of the whole run. */
	Elapsed time.Duration
	/** Errors holds a message per failed unit. */
	Errors []string
}

/**
 * LoadCompileCommands reads a compilation database and keeps the C++ units.
 *
 * @param path The path of compile_commands.json.
 * @return The C++ translation units.
 */
func LoadCompileCommands(path string) ([]CompileCommand, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var all []CompileCommand
	if err := json.Unmarshal(data, &all); err != nil {
		return nil, fmt.Errorf("clangast: %s: %w", path, err)
	}
	var out []CompileCommand
	for _, c := range all {
		switch strings.ToLower(filepath.Ext(c.File)) {
		case ".cpp", ".cc", ".cxx", ".c++", ".cppm", ".ixx":
			out = append(out, c)
		}
	}
	return out, nil
}

/**
 * splitCommand splits a shell command line into arguments, honouring
 * single and double quotes and backslash escapes.
 *
 * @param s The command line.
 * @return The arguments.
 */
func splitCommand(s string) []string {
	var args []string
	var cur strings.Builder
	var quote rune
	have := false
	for _, r := range s {
		switch {
		case quote != 0:
			if r == quote {
				quote = 0
			} else {
				cur.WriteRune(r)
			}
		case r == '\'' || r == '"':
			quote, have = r, true
		case r == ' ' || r == '\t' || r == '\n':
			if have || cur.Len() > 0 {
				args = append(args, cur.String())
				cur.Reset()
				have = false
			}
		default:
			cur.WriteRune(r)
		}
	}
	if have || cur.Len() > 0 {
		args = append(args, cur.String())
	}
	return args
}

/**
 * dumpArgs builds the clang command line that dumps a unit's AST: the
 * original flags minus output and dependency options, plus the dump options.
 *
 * @param cc The compile command.
 * @param cfg The adapter configuration.
 * @return The clang arguments.
 */
func dumpArgs(cc CompileCommand, cfg *Config) []string {
	args := cc.Arguments
	if len(args) == 0 {
		args = splitCommand(cc.Command)
	}
	var out []string
	for i := 1; i < len(args); i++ { // args[0] is the compiler
		a := args[i]
		switch a {
		case "-c", "-MD", "-MMD", "-MP":
			continue
		case "-o", "-MT", "-MF", "-MQ":
			i++
			continue
		}
		out = append(out, a)
	}
	out = append(out, "-fsyntax-only", "-w", "-Qunused-arguments", "-Wno-unknown-warning-option",
		"-Xclang", "-ast-dump=json", "-Xclang", "-ast-dump-filter="+cfg.Filter)
	return append(out, cfg.ExtraArgs...)
}

/**
 * tail keeps the last bytes written to it, for error messages.
 */
type tail struct {
	/** buf holds the most recent bytes. */
	buf []byte
}

/**
 * Write appends p, keeping only the last 2 KiB.
 *
 * @param p The bytes.
 * @return The number of bytes written and no error.
 */
func (t *tail) Write(p []byte) (int, error) {
	t.buf = append(t.buf, p...)
	if len(t.buf) > 2048 {
		t.buf = t.buf[len(t.buf)-2048:]
	}
	return len(p), nil
}

/**
 * countingReader counts the bytes read through it.
 */
type countingReader struct {
	/** r is the underlying reader. */
	r io.Reader
	/** n is the number of bytes read. */
	n int64
}

/**
 * Read reads from the underlying reader and counts.
 *
 * @param p The buffer.
 * @return The bytes read and any error.
 */
func (c *countingReader) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.n += int64(n)
	return n, err
}

/**
 * unitRun is what reading one translation unit produced.
 */
type unitRun struct {
	/** res is the unit's contribution, or nil when clang produced nothing. */
	res *tuResult
	/** bytes is the amount of JSON read. */
	bytes int64
	/** docs is the number of AST documents read. */
	docs int
	/** deps are the files clang read, as it named them. */
	deps []string
	/** problem says why the unit could not be read completely, or is "". */
	problem string
}

/**
 * runUnit runs clang over one translation unit and extracts its graph
 * contribution. A unit with compile errors still yields what clang could
 * read, but is reported as a problem: the graph is missing some of it.
 *
 * @param ctx Cancels the run.
 * @param cc The translation unit.
 * @param cfg The adapter configuration.
 * @return What the run produced.
 */
func runUnit(ctx context.Context, cc CompileCommand, cfg *Config) unitRun {
	clang := cfg.Clang
	if clang == "" {
		clang = "clang++"
	}
	depFile, err := os.CreateTemp("", "doxythings-*.d")
	if err != nil {
		return unitRun{problem: err.Error()}
	}
	depFile.Close()
	defer os.Remove(depFile.Name())
	args := append(dumpArgs(cc, cfg), "-MD", "-MF", depFile.Name())
	cmd := exec.CommandContext(ctx, clang, args...)
	cmd.Dir = cc.Directory
	var errTail tail
	cmd.Stderr = &errTail
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return unitRun{problem: err.Error()}
	}
	if err := cmd.Start(); err != nil {
		return unitRun{problem: err.Error()}
	}
	cr := &countingReader{r: stdout}
	x := newExtractor(cfg, cc.Directory)
	run := unitRun{}
	decodeErr := Decode(cr, func(n *Node) error {
		run.docs++
		x.Document(n)
		return nil
	})
	io.Copy(io.Discard, stdout) // let clang finish if decoding stopped early
	waitErr := cmd.Wait()
	run.bytes = cr.n
	if data, err := os.ReadFile(depFile.Name()); err == nil {
		run.deps = parseDeps(string(data))
	}
	switch {
	case decodeErr != nil:
		run.problem = "decoding the AST: " + decodeErr.Error()
	case waitErr != nil:
		run.problem = firstError(errTail.buf, waitErr)
	}
	if run.docs > 0 || decodeErr == nil && waitErr == nil {
		run.res = x.res
	}
	return run
}

/**
 * firstError picks the compiler's first error message from its output.
 *
 * @param stderr The end of the compiler's error output.
 * @param err The exit error, used when no message is found.
 * @return The message.
 */
func firstError(stderr []byte, err error) string {
	for _, line := range strings.Split(string(stderr), "\n") {
		if strings.Contains(line, "error:") {
			return strings.TrimSpace(line)
		}
	}
	if msg := strings.TrimSpace(string(stderr)); msg != "" {
		return msg
	}
	return err.Error()
}

/**
 * parseDeps reads the file list of a make-style dependency file, as written
 * by clang's -MD option: "target: dep dep \" with escaped spaces.
 *
 * @param s The dependency file's content.
 * @return The files, in the order listed.
 */
func parseDeps(s string) []string {
	s = strings.ReplaceAll(s, "\\\r\n", " ")
	s = strings.ReplaceAll(s, "\\\n", " ")
	if i := strings.Index(s, ": "); i >= 0 {
		s = s[i+2:]
	}
	var out []string
	var cur strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c == '\\' && i+1 < len(s) && (s[i+1] == ' ' || s[i+1] == '#'):
			cur.WriteByte(s[i+1])
			i++
		case c == '$' && i+1 < len(s) && s[i+1] == '$':
			cur.WriteByte('$')
			i++
		case c == ' ' || c == '\t' || c == '\n' || c == '\r':
			if cur.Len() > 0 {
				out = append(out, cur.String())
				cur.Reset()
			}
		default:
			cur.WriteByte(c)
		}
	}
	if cur.Len() > 0 {
		out = append(out, cur.String())
	}
	return out
}

/**
 * Build runs clang over every translation unit and merges the results into
 * one graph. The units run in parallel but are merged in the order of their
 * file names, so the graph does not depend on which finished first. The
 * graph's Inputs record what it was read from, and every unit that could
 * not be read completely.
 *
 * @param ctx Cancels the build.
 * @param cmds The translation units.
 * @param cfg The adapter configuration.
 * @return The graph and statistics about the run.
 */
func Build(ctx context.Context, cmds []CompileCommand, cfg *Config) (*graph.Graph, Stats) {
	start := time.Now()
	jobs := cfg.Jobs
	if jobs <= 0 {
		jobs = runtime.NumCPU()
	}
	units := sortedUnits(cmds)
	runs := make([]unitRun, len(units))
	work := make(chan int)
	var wg sync.WaitGroup
	for i := 0; i < jobs; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range work {
				runs[i] = runUnit(ctx, units[i], cfg)
			}
		}()
	}
	for i := range units {
		work <- i
	}
	close(work)
	wg.Wait()

	b := NewBuilder(cfg)
	st := Stats{Units: len(units)}
	in := &graph.Inputs{Toolchain: Toolchain(cfg.Clang), Files: map[string]string{}}
	digests := map[string][]string{}
	for i, run := range runs {
		cc := units[i]
		if run.res != nil {
			b.Merge(run.res)
		}
		st.Bytes += run.bytes
		st.Documents += run.docs
		file := relToRoot(cfg.Root, cc.Directory, cc.File)
		digests[file] = append(digests[file], UnitDigest(cc, cfg))
		for _, d := range run.deps {
			if rel := relToRoot(cfg.Root, cc.Directory, d); rel != "" && in.Files[rel] == "" {
				in.Files[rel] = fileBlob(filepath.Join(cfg.Root, rel))
			}
		}
		if run.problem != "" {
			st.Failed++
			st.Errors = append(st.Errors, file+": "+run.problem)
			in.Problems = append(in.Problems, graph.Problem{File: file, Message: run.problem})
		}
	}
	g, unresolved := b.Finish()
	in.Units = combineDigests(digests)
	in.Fingerprint = in.Digest()
	g.Inputs = in
	st.Unresolved = unresolved
	g.Generator.Version = "dev"
	st.Elapsed = time.Since(start)
	return g, st
}
