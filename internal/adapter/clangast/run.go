package clangast

import (
	"bytes"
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
	/** Failed is how many ended with a non-zero clang exit and no output. */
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
 * runUnit runs clang over one translation unit and extracts its graph
 * contribution.
 *
 * @param ctx Cancels the run.
 * @param cc The translation unit.
 * @param cfg The adapter configuration.
 * @return The unit's results, the bytes and documents read, and any error;
 * results are returned even when clang exited non-zero, since the AST of
 * code with errors is still useful.
 */
func runUnit(ctx context.Context, cc CompileCommand, cfg *Config) (*tuResult, int64, int, error) {
	clang := cfg.Clang
	if clang == "" {
		clang = "clang++"
	}
	cmd := exec.CommandContext(ctx, clang, dumpArgs(cc, cfg)...)
	cmd.Dir = cc.Directory
	var errTail tail
	cmd.Stderr = &errTail
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, 0, 0, err
	}
	if err := cmd.Start(); err != nil {
		return nil, 0, 0, err
	}
	cr := &countingReader{r: stdout}
	x := newExtractor(cfg, cc.Directory)
	docs := 0
	decodeErr := Decode(cr, func(n *Node) error {
		docs++
		x.Document(n)
		return nil
	})
	waitErr := cmd.Wait()
	if decodeErr != nil {
		return x.res, cr.n, docs, fmt.Errorf("%s: decoding AST: %w", cc.File, decodeErr)
	}
	if waitErr != nil && docs == 0 {
		return nil, cr.n, 0, fmt.Errorf("%s: %w: %s", cc.File, waitErr, bytes.TrimSpace(errTail.buf))
	}
	return x.res, cr.n, docs, nil
}

/**
 * Build runs clang over every translation unit and merges the results into
 * one graph.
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
	b := NewBuilder(cfg)
	st := Stats{Units: len(cmds)}
	var mu sync.Mutex
	work := make(chan CompileCommand)
	var wg sync.WaitGroup
	for i := 0; i < jobs; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for cc := range work {
				res, n, docs, err := runUnit(ctx, cc, cfg)
				if res != nil {
					b.Merge(res)
				}
				mu.Lock()
				st.Bytes += n
				st.Documents += docs
				if err != nil {
					st.Failed++
					st.Errors = append(st.Errors, err.Error())
				}
				mu.Unlock()
			}
		}()
	}
	for _, cc := range cmds {
		work <- cc
	}
	close(work)
	wg.Wait()
	g, unresolved := b.Finish()
	st.Unresolved = unresolved
	g.Generator.Version = "dev"
	st.Elapsed = time.Since(start)
	return g, st
}
