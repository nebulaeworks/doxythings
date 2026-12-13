/**
 * Package coverage reads test coverage reports and attaches them to an
 * explorer graph: how much of each function the tests ran, and which lines.
 * It reads LCOV tracefiles, which most coverage tools can write, and
 * gcovr's JSON report.
 */
package coverage

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"path"
	"sort"
	"strconv"
	"strings"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * File is the coverage of one source file.
 */
type File struct {
	/** Lines maps each line holding code to how many times it ran. */
	Lines map[int]int
	/** Branches maps a line to its branch outcomes: how many, and how many happened. */
	Branches map[int][2]int
	/** Functions are the functions the report names, with their first lines. */
	Functions []Function
}

/**
 * Function is one function a report names.
 */
type Function struct {
	/** Line is its first line. */
	Line int
	/** Calls is how many times it was called. */
	Calls int
}

/**
 * Report is a whole coverage report.
 */
type Report struct {
	/** Format is the report's format: "lcov" or "gcovr". */
	Format string
	/** Files maps each file's path, as the report gives it, to its coverage. */
	Files map[string]*File
}

/**
 * file returns the coverage of a path, adding it when new.
 *
 * @param name The path.
 * @return Its coverage.
 */
func (r *Report) file(name string) *File {
	f := r.Files[name]
	if f == nil {
		f = &File{Lines: map[int]int{}, Branches: map[int][2]int{}}
		r.Files[name] = f
	}
	return f
}

/**
 * Read reads a coverage report, telling the format from its content: gcovr
 * JSON starts with a brace, anything else is read as LCOV.
 *
 * @param r Where to read from.
 * @return The report, or an error when it is neither format.
 */
func Read(r io.Reader) (*Report, error) {
	data, err := io.ReadAll(r)
	if err != nil {
		return nil, err
	}
	if t := bytes.TrimSpace(data); len(t) > 0 && t[0] == '{' {
		return readGcovr(t)
	}
	return readLCOV(data)
}

/**
 * readLCOV reads an LCOV tracefile: SF starts a file, DA gives a line's
 * count, FN and FNDA a function's line and calls, BRDA a branch outcome.
 * Counts for the same line from several records are added up.
 *
 * @param data The tracefile.
 * @return The report.
 */
func readLCOV(data []byte) (*Report, error) {
	rep := &Report{Format: "lcov", Files: map[string]*File{}}
	var cur *File
	fnLine := map[string]int{}
	sc := bufio.NewScanner(bytes.NewReader(data))
	sc.Buffer(make([]byte, 1<<20), 1<<20)
	records := 0
	for n := 1; sc.Scan(); n++ {
		line := strings.TrimSpace(sc.Text())
		tag, rest, ok := strings.Cut(line, ":")
		if !ok {
			if line == "end_of_record" {
				cur = nil
			}
			continue
		}
		f := strings.Split(rest, ",")
		num := func(i int) int {
			if i >= len(f) {
				return 0
			}
			v, _ := strconv.Atoi(strings.TrimSpace(f[i]))
			return v
		}
		if tag == "SF" {
			cur, fnLine = rep.file(rest), map[string]int{}
			records++
			continue
		}
		if cur == nil {
			continue
		}
		switch tag {
		case "DA":
			if len(f) < 2 {
				return nil, fmt.Errorf("coverage: line %d: malformed DA record", n)
			}
			cur.Lines[num(0)] += num(1)
		case "FN":
			// FN:line,name or, in LCOV 2, FN:line,end line,name. Names
			// may hold commas, as in std::map<int, int>.
			if _, name, ok := strings.Cut(rest, ","); ok {
				if end, after, ok := strings.Cut(name, ","); ok && isNumber(end) {
					name = after
				}
				fnLine[name] = num(0)
			}
		case "FNDA":
			if _, name, ok := strings.Cut(rest, ","); ok {
				if l, ok := fnLine[name]; ok {
					cur.Functions = append(cur.Functions, Function{Line: l, Calls: num(0)})
				}
			}
		case "BRDA":
			if len(f) >= 4 {
				b := cur.Branches[num(0)]
				b[0]++
				if f[3] != "-" && num(3) > 0 {
					b[1]++
				}
				cur.Branches[num(0)] = b
			}
		}
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	if records == 0 {
		return nil, fmt.Errorf("coverage: not an LCOV tracefile or gcovr JSON report")
	}
	return rep, nil
}

/**
 * isNumber reports whether a field is a whole number.
 *
 * @param s The field.
 * @return True for digits only.
 */
func isNumber(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

/**
 * gcovrReport is the part of gcovr's JSON report that is read.
 */
type gcovrReport struct {
	/** Files lists each file's coverage. */
	Files []struct {
		/** File is the path, relative to gcovr's root. */
		File string `json:"file"`
		/** Lines lists each line's count; a line may appear once per function it is part of. */
		Lines []struct {
			/** LineNumber is the line. */
			LineNumber int `json:"line_number"`
			/** Count is how many times it ran. */
			Count int `json:"count"`
			/** NonCode marks a line gcov counted that holds no code. */
			NonCode bool `json:"gcovr/noncode"`
			/** Branches are the line's branch outcomes. */
			Branches []struct {
				/** Count is how many times the outcome happened. */
				Count int `json:"count"`
				/** Throw marks the way out taken when a call throws. */
				Throw bool `json:"throw"`
			} `json:"branches"`
		} `json:"lines"`
		/** Functions lists the functions in the file. */
		Functions []struct {
			/** LineNo is the function's first line. */
			LineNo int `json:"lineno"`
			/** ExecutionCount is how many times it was called. */
			ExecutionCount int `json:"execution_count"`
		} `json:"functions"`
	} `json:"files"`
}

/**
 * readGcovr reads gcovr's JSON report.
 *
 * @param data The report.
 * @return The report.
 */
func readGcovr(data []byte) (*Report, error) {
	var raw gcovrReport
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, fmt.Errorf("coverage: %w", err)
	}
	rep := &Report{Format: "gcovr", Files: map[string]*File{}}
	for _, rf := range raw.Files {
		f := rep.file(rf.File)
		for _, l := range rf.Lines {
			if l.NonCode {
				continue
			}
			f.Lines[l.LineNumber] += l.Count
			if len(l.Branches) > 0 {
				b := f.Branches[l.LineNumber]
				for _, br := range l.Branches {
					if br.Throw {
						continue // every call can throw: not a choice the code makes
					}
					b[0]++
					if br.Count > 0 {
						b[1]++
					}
				}
				if b[0] > 0 {
					f.Branches[l.LineNumber] = b
				}
			}
		}
		for _, fn := range rf.Functions {
			f.Functions = append(f.Functions, Function{Line: fn.LineNo, Calls: fn.ExecutionCount})
		}
	}
	return rep, nil
}

/**
 * match finds the report's file for a graph path. Reports name files
 * relative to some root or absolutely, so a report path matches when it is
 * the graph path or ends with "/" and the graph path.
 *
 * @param rep The report.
 * @return A function from graph path to the file's coverage, or nil.
 */
func match(rep *Report) func(string) *File {
	index := map[string][]string{}
	for name := range rep.Files {
		clean := path.Clean(strings.ReplaceAll(name, "\\", "/"))
		index[path.Base(clean)] = append(index[path.Base(clean)], name)
	}
	cache := map[string]*File{}
	return func(p string) *File {
		if f, ok := cache[p]; ok {
			return f
		}
		var best *File
		bestLen := -1
		for _, name := range index[path.Base(p)] {
			clean := path.Clean(strings.ReplaceAll(name, "\\", "/"))
			if clean == p || strings.HasSuffix(clean, "/"+p) {
				// Prefer the shortest report path: the closest to the graph's.
				if bestLen < 0 || len(clean) < bestLen {
					best, bestLen = rep.Files[name], len(clean)
				}
			}
		}
		cache[p] = best
		return best
	}
}

/**
 * Attach records the report on the graph: on every function defined in a
 * file the report covers, how many of its lines hold code and ran, its
 * branches and calls; and on the graph, the line and branch counts of those
 * files, for showing them beside the code and on its flowchart. A function in a covered file whose lines
 * the report does not mention was never compiled into a test, and gets a
 * coverage of no lines. Functions in files the report does not cover get
 * none.
 *
 * @param g The graph.
 * @param rep The report.
 * @return How many functions were given coverage.
 */
func Attach(g *graph.Graph, rep *Report) int {
	find := match(rep)
	matched := 0
	lines := map[string]*File{}
	for i := range g.Entities {
		e := &g.Entities[i]
		if e.Def == nil {
			continue
		}
		f := find(e.Def.File)
		if f == nil {
			continue
		}
		lines[e.Def.File] = f
		end := e.Def.EndLine
		if end < e.Def.Line {
			end = e.Def.Line
		}
		c := graph.Coverage{}
		for l := e.Def.Line; l <= end; l++ {
			if n, ok := f.Lines[l]; ok {
				c.Lines++
				if n > 0 {
					c.Covered++
				}
			}
			b := f.Branches[l]
			c.Branches += b[0]
			c.BranchesTaken += b[1]
		}
		// The function's own records start on its first line, or the
		// earliest within it; later ones are lambdas inside it.
		first := 0
		for _, fn := range f.Functions {
			if fn.Line >= e.Def.Line && fn.Line <= end && (first == 0 || fn.Line < first) {
				first = fn.Line
			}
		}
		for _, fn := range f.Functions {
			if first != 0 && fn.Line == first {
				c.Calls += fn.Calls // one record per instantiation of a template
			}
		}
		e.Coverage = &c
		matched++
	}
	if matched > 0 {
		g.Coverage = &graph.CoverageReport{Format: rep.Format, Lines: map[string][][2]int{}, Branches: map[string][][3]int{}}
		for p, f := range lines {
			if len(f.Branches) > 0 {
				bs := make([][3]int, 0, len(f.Branches))
				for l, b := range f.Branches {
					bs = append(bs, [3]int{l, b[0], b[1]})
				}
				sort.Slice(bs, func(i, j int) bool { return bs[i][0] < bs[j][0] })
				g.Coverage.Branches[p] = bs
			}
			ls := make([][2]int, 0, len(f.Lines))
			for l, n := range f.Lines {
				ls = append(ls, [2]int{l, n})
			}
			sort.Slice(ls, func(i, j int) bool { return ls[i][0] < ls[j][0] })
			g.Coverage.Lines[p] = ls
		}
	}
	return matched
}
