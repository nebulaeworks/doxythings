package clangast

import (
	"fmt"
	"sort"
	"strings"
	"sync"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * maxSites is how many occurrence sites a relation keeps.
 */
const maxSites = 5

/**
 * entityRec is an entity found in one translation unit, with the extra
 * facts the builder needs but the graph does not store.
 */
type entityRec struct {
	/** Entity is the entity; its ID is the stable key. */
	Entity graph.Entity
	/** Sig is a method's type text, used to match overrides. */
	Sig string
}

/**
 * occ is one occurrence of a relation between two entity keys.
 */
type occ struct {
	/** Kind is the relation kind. */
	Kind string
	/** From is the source entity key. */
	From string
	/** To is the target entity key. */
	To string
	/** Certainty is the relation's certainty. */
	Certainty string
	/** Detail holds kind-specific fields. */
	Detail map[string]string
	/** Site is where it occurs. */
	Site graph.Site
	/** Col distinguishes occurrences on the same line. */
	Col int
}

/**
 * pending is a relation whose target is a type name that can only be
 * resolved once every entity is known.
 */
type pending struct {
	/** From is the source entity key. */
	From string
	/** Use is the classified use; its Name is the unresolved type name. */
	Use Use
	/** Scope is the qualified name of the scope the name was written in. */
	Scope string
	/** Site is where it occurs. */
	Site graph.Site
	/** Col distinguishes occurrences on the same line. */
	Col int
}

/**
 * tuResult is everything one translation unit contributed.
 */
type tuResult struct {
	/** Entities are the entities the unit declares or defines. */
	Entities []entityRec
	/** Occs are the resolved relation occurrences. */
	Occs []occ
	/** Pending are the relations awaiting type-name resolution. */
	Pending []pending
	/** Unresolved lists the positions of calls clang could not resolve. */
	Unresolved []string
	/** Notes are the comments and parameter names of function declarations. */
	Notes []docNote
	/** Bodies are the function definitions the unit contains. */
	Bodies []bodyRec
}

/**
 * docNote is what one declaration of a function says about it: its comment
 * and its parameter names. A function declared in a header and defined in a
 * source file gets one note from each.
 */
type docNote struct {
	/** Key is the function's entity key. */
	Key string
	/** Doc is the declaration's documentation, or nil. */
	Doc *graph.Doc
	/** Params are the declaration's parameters. */
	Params []graph.Param
	/** File is the file the declaration is in, or "". */
	File string
	/** Body is set when the declaration is a definition with a body. */
	Body bool
}

/**
 * docWeight measures how much a piece of documentation says, to keep the
 * fullest of several.
 *
 * @param d The documentation, or nil.
 * @return A size; 0 for nil.
 */
func docWeight(d *graph.Doc) int {
	if d == nil {
		return 0
	}
	w := len(d.Brief) + len(d.Details) + len(d.Returns)
	for _, p := range d.Params {
		w += len(p.Text) + 1
	}
	for _, p := range d.TParams {
		w += len(p.Text) + 1
	}
	for _, t := range d.Throws {
		w += len(t.Text) + len(t.Type) + 1
	}
	for _, n := range d.Notes {
		w += len(n.Text) + 1
	}
	return w
}

/**
 * named counts the parameters that have names.
 *
 * @param ps The parameters.
 * @return How many are named.
 */
func named(ps []graph.Param) int {
	n := 0
	for _, p := range ps {
		if p.Name != "" {
			n++
		}
	}
	return n
}

/**
 * applyNotes merges the notes of one function into its entity. The
 * declarations' comments describe the function: the fullest wins. The
 * comment on a definition in another file, such as a source file for a
 * header's declaration, is about the implementation and becomes an
 * implementation note, unless nothing else documents the function, when it
 * is the description, as Doxygen treats it. Parameters with more names win.
 * Ties go to the text that sorts first, so the result does not depend on the
 * order the translation units finished in.
 *
 * @param e The entity.
 * @param notes Its notes.
 */
func applyNotes(e *graph.Entity, notes []docNote) {
	declFile := ""
	if e.Loc != nil {
		declFile = e.Loc.File
	}
	isImpl := func(n docNote) bool { return n.Body && n.File != "" && declFile != "" && n.File != declFile }
	better := func(a, b *graph.Doc) bool {
		wa, wb := docWeight(a), docWeight(b)
		return wa > wb || (wa == wb && wa > 0 && a.Brief < b.Brief)
	}
	public := e.Doc
	var impl []*graph.Doc
	for _, n := range notes {
		switch {
		case n.Doc == nil:
		case isImpl(n):
			impl = append(impl, n.Doc)
		case better(n.Doc, public):
			public = n.Doc
		}
	}
	sort.Slice(impl, func(i, j int) bool { return better(impl[i], impl[j]) })
	if docWeight(public) == 0 && len(impl) > 0 {
		// Nothing describes the function but its definition, so that is its description.
		public, impl = impl[0], impl[1:]
	}
	var internal []string
	seen := map[string]bool{}
	add := func(t string) {
		if t != "" && !seen[t] {
			seen[t] = true
			internal = append(internal, t)
		}
	}
	if public != nil {
		add(public.Internal)
	}
	for _, n := range notes {
		if n.Doc != nil && n.Doc != public && !isImpl(n) {
			add(n.Doc.Internal)
		}
	}
	for _, d := range impl {
		add(docAsText(d))
	}
	if public != nil || len(internal) > 0 {
		d := graph.Doc{}
		if public != nil {
			d = *public
		}
		if e.Doc != nil {
			d.Href = e.Doc.Href
		}
		d.Internal = strings.Join(internal, "\n\n")
		e.Doc = &d
	}
	e.Params = bestParams(e.Params, notes)
}

/**
 * bestParams picks the parameter list with the most names among an
 * entity's own and its declarations'. Ties go to the names that sort first.
 *
 * @param own The entity's parameters so far.
 * @param notes The declarations' notes.
 * @return The parameters to keep.
 */
func bestParams(own []graph.Param, notes []docNote) []graph.Param {
	key := func(ps []graph.Param) string {
		var sb strings.Builder
		for _, p := range ps {
			sb.WriteString(p.Name + ",")
		}
		return sb.String()
	}
	best := own
	for _, n := range notes {
		if len(n.Params) == 0 {
			continue
		}
		a, b := named(n.Params), named(best)
		if len(best) == 0 || a > b || (a == b && key(n.Params) < key(best)) {
			best = n.Params
		}
	}
	return best
}

/**
 * relKey identifies a relation for merging.
 */
type relKey struct {
	/** kind is the relation kind. */
	kind string
	/** from is the source key. */
	from string
	/** to is the target key. */
	to string
	/** cert is the certainty. */
	cert string
	/** detail is the detail map, flattened. */
	detail string
}

/**
 * relAccum collects the distinct occurrences of one relation.
 */
type relAccum struct {
	/** detail is the relation's detail. */
	detail map[string]string
	/** sites are the distinct occurrences, keyed by file:line:col. */
	sites map[string]graph.Site
}

/**
 * Builder merges translation units into one graph. It is safe for concurrent
 * use by Merge.
 */
type Builder struct {
	/** cfg is the adapter's configuration. */
	cfg *Config
	/** mu guards everything below. */
	mu sync.Mutex
	/** entities are the entities by key. */
	entities map[string]*entityRec
	/** notes are the function declarations' comments and parameter names, applied at the end. */
	notes []docNote
	/** rels are the accumulated relations. */
	rels map[relKey]*relAccum
	/** pend are the unresolved relations from every unit. */
	pend []pending
	/** unresolved is the set of distinct unresolved call positions. */
	unresolved map[string]bool
	/** bodies are the function definitions, by entity key; the first seen wins. */
	bodies map[string]bodyRec
}

/**
 * NewBuilder returns an empty builder.
 *
 * @param cfg The adapter configuration.
 * @return The builder.
 */
func NewBuilder(cfg *Config) *Builder {
	return &Builder{cfg: cfg, entities: map[string]*entityRec{}, rels: map[relKey]*relAccum{}, unresolved: map[string]bool{},
		bodies: map[string]bodyRec{}}
}

/**
 * Merge adds one translation unit's results.
 *
 * @param tu The unit's results.
 */
func (b *Builder) Merge(tu *tuResult) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for i := range tu.Entities {
		rec := tu.Entities[i]
		if old, ok := b.entities[rec.Entity.ID]; ok {
			if old.Entity.Loc == nil {
				old.Entity.Loc = rec.Entity.Loc
			}
			for k, v := range rec.Entity.Attrs {
				if v {
					if old.Entity.Attrs == nil {
						old.Entity.Attrs = map[string]bool{}
					}
					old.Entity.Attrs[k] = true
				}
			}
			continue
		}
		b.entities[rec.Entity.ID] = &rec
	}
	for _, o := range tu.Occs {
		b.addOcc(o)
	}
	b.pend = append(b.pend, tu.Pending...)
	b.notes = append(b.notes, tu.Notes...)
	for _, p := range tu.Unresolved {
		b.unresolved[p] = true
	}
	for _, d := range tu.Bodies {
		if _, ok := b.bodies[d.Key]; !ok {
			b.bodies[d.Key] = d
		}
	}
}

/**
 * detailKey flattens a detail map into a stable string.
 *
 * @param d The detail map.
 * @return The flattened form.
 */
func detailKey(d map[string]string) string {
	keys := make([]string, 0, len(d))
	for k := range d {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var sb strings.Builder
	for _, k := range keys {
		sb.WriteString(k + "=" + d[k] + ";")
	}
	return sb.String()
}

/**
 * addOcc records an occurrence, counting each source position once however
 * many translation units see it. The caller holds the lock.
 *
 * @param o The occurrence.
 */
func (b *Builder) addOcc(o occ) {
	k := relKey{o.Kind, o.From, o.To, o.Certainty, detailKey(o.Detail)}
	acc := b.rels[k]
	if acc == nil {
		acc = &relAccum{detail: o.Detail, sites: map[string]graph.Site{}}
		b.rels[k] = acc
	}
	acc.sites[fmt.Sprintf("%s:%d:%d", o.Site.File, o.Site.Line, o.Col)] = o.Site
}

/**
 * typeKinds are the entity kinds a type name can refer to.
 */
var typeKinds = map[string]bool{"class": true, "struct": true, "union": true, "enum": true, "class-template": true}

/**
 * resolver finds the entity a type name written in some scope refers to.
 */
type resolver struct {
	/** types maps qualified name to entity key. */
	types map[string]string
	/** sep is the scope separator. */
	sep string
}

/**
 * resolve looks a name up from the innermost scope outwards.
 *
 * @param name The type name as written.
 * @param scope The qualified name of the scope it was written in.
 * @return The entity key, or "" when the name is not a project type.
 */
func (r resolver) resolve(name, scope string) string {
	name = strings.TrimPrefix(name, r.sep)
	for s := scope; ; {
		cand := name
		if s != "" {
			cand = s + r.sep + name
		}
		if k, ok := r.types[cand]; ok {
			return k
		}
		if s == "" {
			return ""
		}
		if i := strings.LastIndex(s, r.sep); i >= 0 {
			s = s[:i]
		} else {
			s = ""
		}
	}
}

/**
 * Finish resolves type names, adds possible-override calls, prunes empty
 * namespaces and returns the finished graph.
 *
 * @return The graph, and the number of calls clang could not resolve.
 */
func (b *Builder) Finish() (*graph.Graph, int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	sep := "::"
	r := resolver{types: map[string]string{}, sep: sep}
	for k, e := range b.entities {
		if typeKinds[e.Entity.Kind] {
			r.types[e.Entity.QName] = k
		}
	}
	for _, p := range b.pend {
		to := r.resolve(p.Use.Name, p.Scope)
		if to == "" || to == p.From {
			continue
		}
		cert := p.Use.Certainty
		if cert == "" {
			cert = graph.Exact
		}
		b.addOcc(occ{p.Use.Kind, p.From, to, cert, p.Use.Detail, p.Site, p.Col})
	}
	byKey := map[string][]docNote{}
	for _, n := range b.notes {
		byKey[n.Key] = append(byKey[n.Key], n)
	}
	for k, notes := range byKey {
		if rec := b.entities[k]; rec != nil {
			applyNotes(&rec.Entity, notes)
		}
	}
	for k, d := range b.bodies {
		if rec := b.entities[k]; rec != nil {
			d.apply(&rec.Entity)
		}
	}
	b.addOverrides()
	b.markAbstract()
	b.pruneNamespaces()

	g := &graph.Graph{
		Format: graph.Format, Version: graph.Version, Language: "c++", ScopeSeparator: sep,
		Generator:     graph.Generator{Name: "doxythings", Source: "clang-ast"},
		EntityKinds:   entityKinds(),
		RelationKinds: graph.CoreRelationKinds(),
	}
	for _, e := range b.entities {
		g.Entities = append(g.Entities, e.Entity)
	}
	for k, acc := range b.rels {
		if b.entities[k.from] == nil || b.entities[k.to] == nil {
			continue
		}
		rel := graph.Relation{Kind: k.kind, From: k.from, To: k.to, Certainty: k.cert,
			Detail: acc.detail, Weight: len(acc.sites)}
		for _, s := range acc.sites {
			rel.Sites = append(rel.Sites, s)
		}
		sort.Slice(rel.Sites, func(i, j int) bool {
			if rel.Sites[i].File != rel.Sites[j].File {
				return rel.Sites[i].File < rel.Sites[j].File
			}
			return rel.Sites[i].Line < rel.Sites[j].Line
		})
		if len(rel.Sites) > maxSites {
			rel.Sites = rel.Sites[:maxSites]
		}
		g.Relations = append(g.Relations, rel)
	}
	g.Sort()
	return g, len(b.unresolved)
}

/**
 * addOverrides adds a possible call from each caller of a virtual method to
 * every override of it in derived classes, since the dynamic type is
 * unknown. The caller holds the lock.
 */
func (b *Builder) addOverrides() {
	derived := map[string][]string{} // base class key -> derived class keys
	for k := range b.rels {
		if k.kind == "inherits" {
			derived[k.to] = append(derived[k.to], k.from)
		}
	}
	methods := map[string]map[string]string{} // class key -> "name sig" -> method key
	for k, e := range b.entities {
		if e.Entity.Kind == "method" && e.Entity.Parent != "" {
			if methods[e.Entity.Parent] == nil {
				methods[e.Entity.Parent] = map[string]string{}
			}
			methods[e.Entity.Parent][e.Entity.Name+" "+e.Sig] = k
		}
	}
	var closure func(class string, seen map[string]bool) []string
	closure = func(class string, seen map[string]bool) []string {
		var out []string
		for _, d := range derived[class] {
			if !seen[d] {
				seen[d] = true
				out = append(out, d)
				out = append(out, closure(d, seen)...)
			}
		}
		return out
	}
	type call struct {
		from, to string
		acc      *relAccum
	}
	var calls []call
	for k, acc := range b.rels {
		if k.kind != "calls" || k.cert != graph.Exact {
			continue
		}
		t := b.entities[k.to]
		if t == nil || !t.Entity.Attrs["virtual"] {
			continue
		}
		calls = append(calls, call{k.from, k.to, acc})
	}
	for _, c := range calls {
		t := b.entities[c.to]
		for _, d := range closure(t.Entity.Parent, map[string]bool{}) {
			if m, ok := methods[d][t.Entity.Name+" "+t.Sig]; ok && m != c.to {
				for _, s := range c.acc.sites {
					b.addOcc(occ{"calls", c.from, m, graph.Possible, map[string]string{"via": "override"}, s, 0})
				}
			}
		}
	}
}

/**
 * markAbstract flags classes that declare a pure virtual method. The caller
 * holds the lock.
 */
func (b *Builder) markAbstract() {
	for _, e := range b.entities {
		if e.Entity.Kind == "method" && e.Entity.Attrs["pure"] {
			if p := b.entities[e.Entity.Parent]; p != nil {
				if p.Entity.Attrs == nil {
					p.Entity.Attrs = map[string]bool{}
				}
				p.Entity.Attrs["abstract"] = true
			}
		}
	}
}

/**
 * pruneNamespaces removes namespaces that contain nothing, which the name
 * filter lets through when a namespace merely matches by substring. The
 * caller holds the lock.
 */
func (b *Builder) pruneNamespaces() {
	for {
		hasChild := map[string]bool{}
		for _, e := range b.entities {
			if e.Entity.Parent != "" {
				hasChild[e.Entity.Parent] = true
			}
		}
		removed := false
		for k, e := range b.entities {
			if e.Entity.Kind == "namespace" && !hasChild[k] {
				delete(b.entities, k)
				removed = true
			}
		}
		if !removed {
			return
		}
	}
}

/**
 * entityKinds returns the entity kinds the adapter emits.
 *
 * @return The kind table.
 */
func entityKinds() map[string]graph.EntityKind {
	return map[string]graph.EntityKind{
		"namespace":         {Class: "scope", Label: "Namespace"},
		"class":             {Class: "type", Label: "Class"},
		"struct":            {Class: "type", Label: "Struct"},
		"union":             {Class: "type", Label: "Union"},
		"enum":              {Class: "type", Label: "Enum"},
		"class-template":    {Class: "type", Label: "Class template"},
		"function":          {Class: "callable", Label: "Function"},
		"method":            {Class: "callable", Label: "Method"},
		"constructor":       {Class: "callable", Label: "Constructor"},
		"destructor":        {Class: "callable", Label: "Destructor"},
		"function-template": {Class: "callable", Label: "Function template"},
		"field":             {Class: "variable", Label: "Field"},
		"variable":          {Class: "variable", Label: "Variable"},
	}
}
