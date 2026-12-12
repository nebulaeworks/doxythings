/**
 * Package graph defines the code-explorer graph file: the language-neutral
 * description of a codebase's entities and the relations between them that
 * adapters write and the viewer reads. docs/explorer/graph-format.md is the
 * specification.
 */
package graph

import (
	"encoding/json"
	"fmt"
	"io"
	"sort"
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
	/** Loc is where the entity is defined. */
	Loc *Location `json:"loc,omitempty"`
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
}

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
 * code always yields the same file.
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
		return a.Certainty < b.Certainty
	})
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
