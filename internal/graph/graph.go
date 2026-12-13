/**
 * Package graph defines the code-explorer graph file: the language-neutral
 * description of a codebase's entities and the relations between them that
 * adapters write and the viewer reads. docs/explorer/graph-format.md is the
 * specification.
 */
package graph

import (
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"sort"
	"strings"
)

/**
 * Format is the value of the "format" field of every graph file.
 */
const Format = "doxythings-graph"

/**
 * Version is the format version this package reads and writes.
 */
const Version = 1

/**
 * Certainty levels of a relation, from most to least reliable.
 */
const (
	/** Exact means the compiler resolved the relation. */
	Exact = "exact"
	/** Instantiated means it was seen only inside template instantiations. */
	Instantiated = "instantiated"
	/** Possible means a guess: an unresolved name or a possible override. */
	Possible = "possible"
	/** Lexical means matched by name or text only. */
	Lexical = "lexical"
)

/**
 * Generator says which tool produced a graph.
 */
type Generator struct {
	/** Name is the tool, e.g. "doxythings". */
	Name string `json:"name"`
	/** Version is the tool's version. */
	Version string `json:"version"`
	/** Source is the adapter, e.g. "clang-ast". */
	Source string `json:"source"`
}

/**
 * EntityKind describes one kind of entity used in a graph.
 */
type EntityKind struct {
	/** Class is the core class: scope, type, callable or variable. */
	Class string `json:"class"`
	/** Label is the kind's display name. */
	Label string `json:"label"`
}

/**
 * RelationKind describes one kind of relation used in a graph.
 */
type RelationKind struct {
	/** Category is structure, behaviour, ownership or data. */
	Category string `json:"category"`
	/** Label is the kind's display name, read from source to target, such as "calls". */
	Label string `json:"label"`
	/** Inverse is the name read from target to source, such as "called by". */
	Inverse string `json:"inverse,omitempty"`
}

/**
 * Location is a place in a source file.
 */
type Location struct {
	/** File is the path, relative to the project root when possible. */
	File string `json:"file"`
	/** Line is the 1-based first line. */
	Line int `json:"line"`
	/** EndLine is the last line, or 0 when unknown. */
	EndLine int `json:"endLine,omitempty"`
}

/**
 * Doc links an entity to its documentation.
 */
type Doc struct {
	/** Brief is the one-line description. */
	Brief string `json:"brief,omitempty"`
	/** Href is the documentation page, relative to the Doxygen output. */
	Href string `json:"href,omitempty"`
	/**
	 * Details is the rest of the description: paragraphs separated by blank
	 * lines, `inline code` in backticks and code blocks fenced with ```.
	 */
	Details string `json:"details,omitempty"`
	/** Params describes the parameters, by name, in the order documented. */
	Params []ParamDoc `json:"params,omitempty"`
	/** TParams describes the template parameters, by name. */
	TParams []ParamDoc `json:"tparams,omitempty"`
	/** Returns describes the return value. */
	Returns string `json:"returns,omitempty"`
	/** Throws lists the exceptions documented as thrown. */
	Throws []ThrowDoc `json:"throws,omitempty"`
	/** Notes are the other documented sections, such as notes and warnings. */
	Notes []NoteDoc `json:"notes,omitempty"`
	/**
	 * Internal holds implementation notes: text marked internal, and comments
	 * on an implementation kept apart from the declaration, such as on a
	 * function's definition in a source file. Same markup as Details.
	 */
	Internal string `json:"internal,omitempty"`
}

/**
 * ParamDoc is the documentation of one parameter.
 */
type ParamDoc struct {
	/** Name is the parameter's name. */
	Name string `json:"name"`
	/** Text describes it, in the same markup as Doc.Details. */
	Text string `json:"text,omitempty"`
	/** Dir is "in", "out" or "in,out" when the documentation says. */
	Dir string `json:"dir,omitempty"`
}

/**
 * ThrowDoc is the documentation of one exception a function throws.
 */
type ThrowDoc struct {
	/** Type is the exception type, as written. */
	Type string `json:"type,omitempty"`
	/** Text says when it is thrown. */
	Text string `json:"text,omitempty"`
}

/**
 * NoteDoc is one other documented section of an entity.
 */
type NoteDoc struct {
	/** Kind is the command that starts it, such as "note", "warning" or "pre". */
	Kind string `json:"kind"`
	/** Text is its content, in the same markup as Doc.Details. */
	Text string `json:"text"`
}

/**
 * Param is one parameter of a function.
 */
type Param struct {
	/** Name is the parameter's name, or "" when it has none. */
	Name string `json:"name,omitempty"`
	/** Type is its type, as written. */
	Type string `json:"type"`
}

/**
 * Entity is one named thing in the code: a namespace, class, function,
 * field and so on.
 */
type Entity struct {
	/** ID is opaque and stable across regenerations for the same entity. */
	ID string `json:"id"`
	/** Name is the unqualified name. */
	Name string `json:"name"`
	/** QName is the qualified name, using the graph's scope separator. */
	QName string `json:"qname"`
	/** Kind is the language's kind of entity; see Graph.EntityKinds. */
	Kind string `json:"kind"`
	/** Parent is the containing entity's ID, or empty at the top level. */
	Parent string `json:"parent,omitempty"`
	/** Access is public, protected, private, or empty when not applicable. */
	Access string `json:"access,omitempty"`
	/** Linkage is external or internal. */
	Linkage string `json:"linkage,omitempty"`
	/** Loc is where the entity is declared, or defined when that comes first. */
	Loc *Location `json:"loc,omitempty"`
	/**
	 * Def is where a function is defined, from its first line to its closing
	 * brace, which may be in another file than Loc: a member function
	 * declared in its class and defined in a source file. It is absent when
	 * the graph saw no body.
	 */
	Def *Location `json:"def,omitempty"`
	/** Doc links to documentation. */
	Doc *Doc `json:"doc,omitempty"`
	/**
	 * Sig is the declared type as the language writes it: a function's type,
	 * such as "double (int) const", or a variable's, such as "std::size_t".
	 */
	Sig string `json:"sig,omitempty"`
	/** Params are a function's parameters, in order. */
	Params []Param `json:"params,omitempty"`
	/** Tags are free labels such as "public-api" or "test". */
	Tags []string `json:"tags,omitempty"`
	/** Attrs are boolean properties such as virtual, static or template. */
	Attrs map[string]bool `json:"attrs,omitempty"`
	/** Metrics measure a function's body; absent when the graph saw no body. */
	Metrics *Metrics `json:"metrics,omitempty"`
	/** Flow is a function body's control flow, for drawing it as a flowchart. */
	Flow []FlowStep `json:"flow,omitempty"`
	/** Coverage is how much of a function the tests ran, when a coverage report was given. */
	Coverage *Coverage `json:"coverage,omitempty"`
}

/**
 * Metrics measure a function's body. Lambdas inside it are left out: they
 * are functions of their own.
 */
type Metrics struct {
	/**
	 * Complexity is the cyclomatic complexity: one more than the number of
	 * decisions, counting each if, loop, case, catch, ?: and && or ||.
	 */
	Complexity int `json:"complexity"`
	/** Depth is the deepest nesting of control statements; an else-if is not deeper. */
	Depth int `json:"depth"`
}

/**
 * FlowStep is one step of a function's control flow. A step's text is not
 * stored: Span locates it in the source, as byte offsets counted from the
 * start of the line the function's definition starts on (Entity.Def), so
 * an edit above the function does not change its flow.
 *
 * Kinds, and what their fields hold:
 *   - "do": statements run in turn; Span covers them.
 *   - "if": Span is the head, "if (...)"; Body runs when it holds, Else otherwise.
 *   - "for", "range", "while": Span is the head; Body is the loop's body.
 *   - "dowhile": Body runs first; Span is the closing "while (...)".
 *   - "switch": Span is the head; Cases are its "case" steps, in order.
 *   - "case": Span is the labels, such as "case 1: case 2:"; Body runs on,
 *     into the next case, unless it ends in a break or return.
 *   - "try": Span is the keyword; Body is the try block; Cases are its "catch" steps.
 *   - "catch": Span is the head, "catch (...)"; Body is the handler.
 *   - "return", "throw", "break", "continue", "goto": leave the normal flow.
 */
type FlowStep struct {
	/** Kind is the kind of step; see above. */
	Kind string `json:"k"`
	/** Span is the step's text, as [from, to) offsets; absent when it is not in the function's file. */
	Span []int `json:"s,omitempty"`
	/** Body is the steps inside: a branch, a loop's body, a case or a handler. */
	Body []FlowStep `json:"body,omitempty"`
	/** Else is the steps an if runs when its condition fails. */
	Else []FlowStep `json:"else,omitempty"`
	/** Cases are a switch's cases or a try's handlers. */
	Cases []FlowStep `json:"cases,omitempty"`
}

/**
 * Coverage is how much of a function a test run executed.
 */
type Coverage struct {
	/** Lines is how many of the function's lines hold code. */
	Lines int `json:"lines"`
	/** Covered is how many of those ran. */
	Covered int `json:"covered"`
	/** Calls is how many times the function was called, when the report says. */
	Calls int `json:"calls,omitempty"`
	/** Branches is how many branch outcomes the function has, when the report says. */
	Branches int `json:"branches,omitempty"`
	/** BranchesTaken is how many of those happened. */
	BranchesTaken int `json:"branchesTaken,omitempty"`
}

/**
 * Site is one place a relation occurs.
 */
type Site struct {
	/** File is the path. */
	File string `json:"file"`
	/** Line is the 1-based line. */
	Line int `json:"line"`
}

/**
 * Relation is a directed, typed link between two entities, stored at the
 * finest level (member to member) for the viewer to aggregate.
 */
type Relation struct {
	/** Kind is the relation kind; see Graph.RelationKinds. */
	Kind string `json:"kind"`
	/** From is the source entity's ID. */
	From string `json:"from"`
	/** To is the target entity's ID. */
	To string `json:"to"`
	/** Weight is the number of distinct occurrences. */
	Weight int `json:"weight"`
	/** Certainty is one of Exact, Instantiated, Possible or Lexical. */
	Certainty string `json:"certainty"`
	/** Detail holds kind-specific fields such as mode or via. */
	Detail map[string]string `json:"detail,omitempty"`
	/** Sites lists up to a few of the occurrences. */
	Sites []Site `json:"sites,omitempty"`
}

/**
 * Graph is a whole graph file.
 */
type Graph struct {
	/** Format is always the Format constant. */
	Format string `json:"format"`
	/** Version is the format version. */
	Version int `json:"version"`
	/** Generator says which tool wrote the file. */
	Generator Generator `json:"generator"`
	/** Language is the source language, e.g. "c++". */
	Language string `json:"language"`
	/** ScopeSeparator splits qualified names: "::" for C++, "." for Go. */
	ScopeSeparator string `json:"scopeSeparator"`
	/** EntityKinds describes every entity kind used. */
	EntityKinds map[string]EntityKind `json:"entityKinds"`
	/** RelationKinds describes every relation kind used. */
	RelationKinds map[string]RelationKind `json:"relationKinds"`
	/** Entities lists every entity. */
	Entities []Entity `json:"entities"`
	/** Relations lists every relation. */
	Relations []Relation `json:"relations"`
	/** Inputs records what the graph was built from, to tell when it is stale. */
	Inputs *Inputs `json:"inputs,omitempty"`
	/**
	 * Coverage holds a test coverage report's line counts, when one was
	 * attached. Adapters never write it: it describes a test run, not the
	 * code, so it is added when the explorer is built.
	 */
	Coverage *CoverageReport `json:"coverage,omitempty"`
}

/**
 * CoverageReport is the part of a coverage report the explorer shows beside
 * the code.
 */
type CoverageReport struct {
	/** Format is the report's format: "lcov" or "gcovr". */
	Format string `json:"format"`
	/**
	 * Lines maps each file with a function in the graph to its lines that
	 * hold code, as [line, times run] pairs in line order.
	 */
	Lines map[string][][2]int `json:"lines"`
	/**
	 * Branches maps the same files to their lines with branches, as
	 * [line, outcomes, outcomes that happened] triples in line order.
	 */
	Branches map[string][][3]int `json:"branches,omitempty"`
}

/**
 * Inputs records what a graph was built from: enough to tell, without
 * building it again, whether the code has changed since. Paths are relative
 * to the project root.
 */
type Inputs struct {
	/**
	 * Fingerprint digests Toolchain, Units and Files; two graphs built from
	 * the same inputs have the same fingerprint.
	 */
	Fingerprint string `json:"fingerprint"`
	/** Toolchain names the compiler that read the code, e.g. "clang version 19.1.0". */
	Toolchain string `json:"toolchain"`
	/**
	 * Units maps each translation unit to a digest of its compiler options,
	 * with machine-specific directories taken out.
	 */
	Units map[string]string `json:"units"`
	/**
	 * Files maps every project file the compiler read to its git blob id,
	 * the id git gives the same content.
	 */
	Files map[string]string `json:"files"`
	/**
	 * Problems lists the units that could not be read completely. A graph
	 * with problems is incomplete: some of the code is missing from it.
	 */
	Problems []Problem `json:"problems,omitempty"`
}

/**
 * Problem is a translation unit the adapter could not read completely.
 */
type Problem struct {
	/** File is the unit. */
	File string `json:"file"`
	/** Message says what went wrong, usually the compiler's first error. */
	Message string `json:"message"`
}

/**
 * BlobID returns the id git gives a file with this content, so a graph's
 * inputs can be compared with a git tree without reading the files.
 *
 * @param data The file's content.
 * @return The id, as 40 hexadecimal digits.
 */
func BlobID(data []byte) string {
	h := sha1.New()
	fmt.Fprintf(h, "blob %d\x00", len(data))
	h.Write(data)
	return hex.EncodeToString(h.Sum(nil))
}

/**
 * Digest computes the fingerprint of the toolchain, units and files.
 *
 * @return The fingerprint, as "sha256:" and 64 hexadecimal digits.
 */
func (in *Inputs) Digest() string {
	h := sha256.New()
	fmt.Fprintf(h, "toolchain\x00%s\x00", in.Toolchain)
	for _, m := range []map[string]string{in.Units, in.Files} {
		keys := make([]string, 0, len(m))
		for k := range m {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			fmt.Fprintf(h, "%s\x00%s\x00", k, m[k])
		}
		h.Write([]byte{1})
	}
	return "sha256:" + hex.EncodeToString(h.Sum(nil))
}

/**
 * Incomplete says whether some of the code could not be read.
 *
 * @return True when there are problems.
 */
func (in *Inputs) Incomplete() bool { return in != nil && len(in.Problems) > 0 }

/**
 * CoreRelationKinds returns the relation kinds every adapter may use.
 *
 * @return A fresh map from relation kind to its description.
 */
func CoreRelationKinds() map[string]RelationKind {
	return map[string]RelationKind{
		"inherits":     {"structure", "inherits", "inherited by"},
		"includes":     {"structure", "includes", "included by"},
		"uses-type":    {"structure", "uses type", "type used by"},
		"instantiates": {"structure", "instantiates", "instantiated by"},
		"calls":        {"behaviour", "calls", "called by"},
		"throws":       {"behaviour", "throws", "thrown by"},
		"reads":        {"data", "reads", "read by"},
		"writes":       {"data", "writes", "written by"},
		"owns":         {"ownership", "owns", "owned by"},
		"borrows":      {"ownership", "borrows", "borrowed by"},
		"creates":      {"ownership", "creates", "created by"},
		"transfers":    {"ownership", "transfers", "transferred by"},
	}
}

/**
 * Validate checks the invariants the viewer relies on: unique IDs, parents
 * that exist and form no cycle, relation endpoints that exist, and every
 * kind declared.
 *
 * @return The first violation found, or nil.
 */
func (g *Graph) Validate() error {
	if g.Format != Format || g.Version != Version {
		return fmt.Errorf("graph: unsupported format %q version %d", g.Format, g.Version)
	}
	byID := make(map[string]*Entity, len(g.Entities))
	for i := range g.Entities {
		e := &g.Entities[i]
		if e.ID == "" {
			return fmt.Errorf("graph: entity %q has no id", e.QName)
		}
		if byID[e.ID] != nil {
			return fmt.Errorf("graph: duplicate entity id %q", e.ID)
		}
		if _, ok := g.EntityKinds[e.Kind]; !ok {
			return fmt.Errorf("graph: entity %q has undeclared kind %q", e.QName, e.Kind)
		}
		byID[e.ID] = e
	}
	for _, e := range g.Entities {
		seen := map[string]bool{e.ID: true}
		for p := e.Parent; p != ""; p = byID[p].Parent {
			if byID[p] == nil {
				return fmt.Errorf("graph: entity %q has missing parent %q", e.QName, p)
			}
			if seen[p] {
				return fmt.Errorf("graph: entity %q has a parent cycle", e.QName)
			}
			seen[p] = true
		}
	}
	for _, r := range g.Relations {
		if byID[r.From] == nil || byID[r.To] == nil {
			return fmt.Errorf("graph: %s relation %q -> %q has a missing endpoint", r.Kind, r.From, r.To)
		}
		if _, ok := g.RelationKinds[r.Kind]; !ok {
			return fmt.Errorf("graph: relation has undeclared kind %q", r.Kind)
		}
	}
	return nil
}

/**
 * Sort puts entities and relations in a deterministic order, so the same
 * code always yields the same file. Relations that share their ends, kind
 * and certainty are told apart by their detail, then their sites.
 */
func (g *Graph) Sort() {
	sort.Slice(g.Entities, func(i, j int) bool {
		a, b := g.Entities[i], g.Entities[j]
		if a.QName != b.QName {
			return a.QName < b.QName
		}
		return a.ID < b.ID
	})
	sort.Slice(g.Relations, func(i, j int) bool {
		a, b := g.Relations[i], g.Relations[j]
		if a.From != b.From {
			return a.From < b.From
		}
		if a.To != b.To {
			return a.To < b.To
		}
		if a.Kind != b.Kind {
			return a.Kind < b.Kind
		}
		if a.Certainty != b.Certainty {
			return a.Certainty < b.Certainty
		}
		if da, db := detailKey(a.Detail), detailKey(b.Detail); da != db {
			return da < db
		}
		return siteKey(a.Sites) < siteKey(b.Sites)
	})
}

/**
 * detailKey flattens a relation's detail into a string that sorts the same
 * on every run.
 *
 * @param d The detail.
 * @return The flattened form.
 */
func detailKey(d map[string]string) string {
	keys := make([]string, 0, len(d))
	for k := range d {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	for _, k := range keys {
		fmt.Fprintf(&b, "%s=%s\x00", k, d[k])
	}
	return b.String()
}

/**
 * siteKey flattens a relation's sites, the last tie-breaker between
 * relations that differ in nothing else.
 *
 * @param sites The sites.
 * @return The flattened form.
 */
func siteKey(sites []Site) string {
	var b strings.Builder
	for _, s := range sites {
		fmt.Fprintf(&b, "%s:%09d\x00", s.File, s.Line)
	}
	return b.String()
}

/**
 * Write sorts and validates the graph, then writes it as indented JSON.
 *
 * @param w Where to write.
 * @return An error if the graph is invalid or the write fails.
 */
func (g *Graph) Write(w io.Writer) error {
	g.Sort()
	if err := g.Validate(); err != nil {
		return err
	}
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	return enc.Encode(g)
}

/**
 * Read parses and validates a graph file.
 *
 * @param r Where to read from.
 * @return The graph, or an error if it is malformed or invalid.
 */
func Read(r io.Reader) (*Graph, error) {
	var g Graph
	if err := json.NewDecoder(r).Decode(&g); err != nil {
		return nil, fmt.Errorf("graph: %w", err)
	}
	if err := g.Validate(); err != nil {
		return nil, err
	}
	return &g, nil
}
