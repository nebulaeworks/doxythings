package clangast

import (
	"fmt"
	"path/filepath"
	"strings"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * scopeFrame is the declaration scope being walked.
 */
type scopeFrame struct {
	/** key is the entity key of the scope, "" at the top level. */
	key string
	/** qname is the scope's qualified name. */
	qname string
	/** internal marks scopes with internal linkage (anonymous namespaces). */
	internal bool
	/** access is the current access level inside a class, else "". */
	access string
}

/**
 * access modes of a variable reference.
 */
const (
	/** modeRead means the value is read. */
	modeRead = 1
	/** modeWrite means the value is assigned. */
	modeWrite = 2
	/**
	 * modeMaybeWrite means a non-const member function is called on the
	 * value, which may change it.
	 */
	modeMaybeWrite = 4
	/** modeWrites is every mode that changes the value. */
	modeWrites = modeWrite | modeMaybeWrite
)

/**
 * bodyJob is a function body to analyse once its whole document has been
 * declared, because a body may name members declared after it.
 */
type bodyJob struct {
	/** node is the function declaration. */
	node *Node
	/** key is the function's entity key. */
	key string
	/** cert is the certainty of relations found in the body. */
	cert string
	/** scope is the qualified name of the function's scope, for type lookup. */
	scope string
}

/**
 * extractor turns the documents of one clang run (one translation unit) into
 * entities and relation occurrences.
 */
type extractor struct {
	/** cfg is the adapter configuration. */
	cfg *Config
	/** res accumulates the unit's results. */
	res *tuResult
	/** ids maps a clang id to the entity key it declares. */
	ids map[string]string
	/** scopes maps a clang id to the scope frame it opens. */
	scopes map[string]scopeFrame
	/** kinds maps an entity key to its entity kind. */
	kinds map[string]string
	/** jobs are the bodies awaiting analysis. */
	jobs []bodyJob
	/** dir is the compilation directory, which relative paths are relative to. */
	dir string
	/** sources caches the files function bodies are read from, by clang's name. */
	sources map[string][]byte
}

/**
 * newExtractor returns an extractor for one translation unit.
 *
 * @param cfg The adapter configuration.
 * @param dir The compilation directory.
 * @return The extractor.
 */
func newExtractor(cfg *Config, dir string) *extractor {
	return &extractor{cfg: cfg, dir: dir, res: &tuResult{}, ids: map[string]string{}, scopes: map[string]scopeFrame{}, kinds: map[string]string{},
		sources: map[string][]byte{}}
}

/**
 * Document processes one top-level document of the dump: declares its
 * entities, then analyses the function bodies it contains.
 *
 * @param n The document's root node.
 */
func (x *extractor) Document(n *Node) {
	sc := scopeFrame{}
	if n.ParentDeclContextID != "" {
		sc = x.scopes[n.ParentDeclContextID]
	}
	x.decl(n, sc)
	jobs := x.jobs
	x.jobs = nil
	for _, j := range jobs {
		x.body(j)
	}
}

/**
 * path makes a position's file relative to the project root.
 *
 * @param p The position.
 * @return The graph site, or false when the file is outside the project.
 */
func (x *extractor) path(p Pos) (graph.Site, bool) {
	f := p.File
	if f == "" {
		return graph.Site{}, false
	}
	if !filepath.IsAbs(f) {
		f = filepath.Join(x.dir, f)
	}
	if x.cfg.Root != "" {
		rel, err := filepath.Rel(x.cfg.Root, f)
		if err != nil || strings.HasPrefix(rel, "..") {
			return graph.Site{}, false
		}
		f = rel
	}
	return graph.Site{File: filepath.ToSlash(f), Line: p.Line}, true
}

/**
 * qualify builds a qualified name.
 *
 * @param scope The scope's qualified name.
 * @param name The unqualified name.
 * @return The qualified name.
 */
func qualify(scope, name string) string {
	if scope == "" {
		return name
	}
	return scope + "::" + name
}

/**
 * declare records an entity for the current unit if it lies in the project.
 *
 * @param n The declaring node.
 * @param key The entity key.
 * @param kind The entity kind.
 * @param name The unqualified name.
 * @param sc The enclosing scope.
 * @param attrs The entity's attributes.
 * @param sig The type text, for methods.
 * @return False when the declaration is outside the project and was skipped.
 */
func (x *extractor) declare(n *Node, key, kind, name string, sc scopeFrame, attrs map[string]bool, sig string) bool {
	site, ok := x.path(n.Pos)
	if !ok && kind != "namespace" {
		return false
	}
	e := graph.Entity{ID: key, Name: name, QName: qualify(sc.qname, name), Kind: kind,
		Parent: sc.key, Access: sc.access, Attrs: attrs}
	if sc.internal {
		e.Linkage = "internal"
	}
	e.Sig = sig
	e.Doc = docOf(n)
	if n.Loc != nil && n.Loc.SpellingLoc != nil {
		e.Tags = []string{"generated"} // its name comes from a macro, as Catch2's test cases do
	}
	if ok {
		endLine := 0
		if end, ok2 := x.path(n.End); ok2 && end.File == site.File {
			endLine = end.Line
		}
		e.Loc = &graph.Location{File: site.File, Line: site.Line, EndLine: endLine}
	}
	x.res.Entities = append(x.res.Entities, entityRec{Entity: e, Sig: sig})
	x.kinds[key] = kind
	return true
}

/**
 * decl dispatches on a declaration node.
 *
 * @param n The declaration.
 * @param sc The enclosing scope.
 */
func (x *extractor) decl(n *Node, sc scopeFrame) {
	if n == nil || n.IsImplicit {
		return
	}
	switch n.Kind {
	case "NamespaceDecl":
		x.namespace(n, sc)
	case "CXXRecordDecl", "RecordDecl":
		x.record(n, sc, false)
	case "ClassTemplateDecl":
		for _, c := range n.Inner {
			if c != nil && c.Kind == "CXXRecordDecl" {
				x.record(c, sc, true)
				break
			}
		}
	case "EnumDecl":
		x.enum(n, sc)
	case "FieldDecl":
		x.field(n, sc)
	case "VarDecl":
		x.variable(n, sc)
	case "FunctionTemplateDecl":
		x.functionTemplate(n, sc)
	case "LinkageSpecDecl":
		for _, c := range n.Inner {
			x.decl(c, sc)
		}
	default:
		if isFunction(n.Kind) {
			x.function(n, sc, "", graph.Exact)
		}
	}
}

/**
 * namespace declares a namespace and walks its contents. An anonymous
 * namespace becomes "(anonymous)" with internal linkage.
 *
 * @param n The namespace declaration.
 * @param sc The enclosing scope.
 */
func (x *extractor) namespace(n *Node, sc scopeFrame) {
	name, internal := n.Name, sc.internal
	if name == "" {
		name, internal = "(anonymous)", true
	}
	key := "c:" + qualify(sc.qname, name)
	inner := scopeFrame{key: key, qname: qualify(sc.qname, name), internal: internal}
	own := scopeFrame{key: sc.key, qname: sc.qname, internal: internal, access: sc.access}
	x.declare(n, key, "namespace", name, own, nil, "") // an anonymous namespace itself has internal linkage
	x.ids[n.ID] = key
	x.scopes[n.ID] = inner
	for _, c := range n.Inner {
		x.decl(c, inner)
	}
}

/**
 * record declares a class, struct or union with its bases and members.
 *
 * @param n The record declaration.
 * @param sc The enclosing scope.
 * @param template Whether it is the pattern of a class template.
 */
func (x *extractor) record(n *Node, sc scopeFrame, template bool) {
	if n.Name == "" || (!n.CompleteDefinition && len(n.Inner) == 0) {
		return
	}
	kind := n.TagUsed
	if kind == "" {
		kind = "struct"
	}
	if template {
		kind = "class-template"
	}
	qname := qualify(sc.qname, n.Name)
	key := "c:" + qname
	attrs := map[string]bool{}
	if template {
		attrs["template"] = true
	}
	if !x.declare(n, key, kind, n.Name, sc, attrs, "") {
		return
	}
	x.ids[n.ID] = key
	access := "private"
	if n.TagUsed == "struct" || n.TagUsed == "union" {
		access = "public"
	}
	frame := scopeFrame{key: key, qname: qname, internal: sc.internal, access: access}
	x.scopes[n.ID] = frame
	site, _ := x.path(n.Pos)
	for _, b := range n.Bases {
		t := ParseType(b.Type.Text())
		x.res.Pending = append(x.res.Pending, pending{From: key, Scope: sc.qname, Site: site, Col: n.Pos.Col,
			Use: Use{"inherits", t.Name, detail("virtual", boolStr(b.IsVirtual), "access", b.Access), graph.Exact}})
	}
	for _, c := range n.Inner {
		if c == nil {
			continue
		}
		if c.Kind == "AccessSpecDecl" {
			frame.access = c.Access
			continue
		}
		x.decl(c, frame)
	}
}

/**
 * boolStr renders a boolean for a detail map; false becomes "" so it is
 * omitted.
 *
 * @param b The value.
 * @return "true" or "".
 */
func boolStr(b bool) string {
	if b {
		return "true"
	}
	return ""
}

/**
 * enum declares an enumeration.
 *
 * @param n The enum declaration.
 * @param sc The enclosing scope.
 */
func (x *extractor) enum(n *Node, sc scopeFrame) {
	if n.Name == "" {
		return
	}
	key := "c:" + qualify(sc.qname, n.Name)
	if x.declare(n, key, "enum", n.Name, sc, nil, "") {
		x.ids[n.ID] = key
	}
}

/**
 * field declares a member variable and the ownership its type implies.
 *
 * @param n The field declaration.
 * @param sc The enclosing class.
 */
func (x *extractor) field(n *Node, sc scopeFrame) {
	if n.Name == "" {
		return
	}
	key := "v:" + qualify(sc.qname, n.Name)
	if !x.declare(n, key, "field", n.Name, sc, nil, writtenType(n.Type)) {
		return
	}
	x.ids[n.ID] = key
	x.typeUses(key, sc.qname, n.Pos, x.cfg.Ownership.FieldUses(ParseType(n.Type.Text())))
	for _, c := range n.Inner {
		x.visit(c, key, graph.Exact, sc.qname, modeRead)
	}
}

/**
 * variable declares a namespace-scope or static member variable.
 *
 * @param n The variable declaration.
 * @param sc The enclosing scope.
 */
func (x *extractor) variable(n *Node, sc scopeFrame) {
	if n.Name == "" {
		return
	}
	key := "v:" + qualify(sc.qname, n.Name)
	attrs := map[string]bool{}
	if n.StorageClass == "static" {
		attrs["static"] = true
	}
	if !x.declare(n, key, "variable", n.Name, sc, attrs, writtenType(n.Type)) {
		return
	}
	x.ids[n.ID] = key
	x.typeUses(key, sc.qname, n.Pos, x.cfg.Ownership.FieldUses(ParseType(n.Type.Text())))
}

/**
 * writtenType returns a variable's type as the code spells it.
 *
 * @param t The type, or nil.
 * @return The type as written, or "" when there is none.
 */
func writtenType(t *TypeInfo) string {
	if t == nil {
		return ""
	}
	return t.QualType
}

/**
 * typeUses queues classified type uses for name resolution.
 *
 * @param from The entity key the uses belong to.
 * @param scope The scope the type was written in.
 * @param pos Where the type is written.
 * @param uses The classified uses.
 */
func (x *extractor) typeUses(from, scope string, pos Pos, uses []Use) {
	site, ok := x.path(pos)
	if !ok {
		return
	}
	for _, u := range uses {
		x.res.Pending = append(x.res.Pending, pending{From: from, Use: u, Scope: scope, Site: site, Col: pos.Col})
	}
}

/**
 * returnType extracts the return type from a function type such as
 * "std::unique_ptr<Shape> (double)".
 *
 * @param qualType The function's type text.
 * @return The return type's text, or "" when it can't be split.
 */
func returnType(qualType string) string {
	depth := 0
	for i, r := range qualType {
		switch r {
		case '<':
			depth++
		case '>':
			depth--
		case '(':
			if depth == 0 {
				return strings.TrimSpace(qualType[:i])
			}
		}
	}
	return ""
}

/**
 * function declares a function or method and queues its body. A definition
 * outside its class resolves to the in-class declaration through previousDecl.
 *
 * @param n The function declaration.
 * @param sc The enclosing scope.
 * @param forceKey The entity key to use, for template patterns and instances.
 * @param cert The certainty of relations found in the body.
 */
func (x *extractor) function(n *Node, sc scopeFrame, forceKey string, cert string) {
	key := forceKey
	if key == "" && n.PreviousDecl != "" {
		key = x.ids[n.PreviousDecl] // an out-of-line definition: reuse the declaration's entity
	}
	if key == "" && n.ParentDeclContextID != "" && sc.key == "" {
		return // an out-of-line definition whose declaration was not dumped
	}
	sig := n.Type.QualType
	if key == "" {
		qname := qualify(sc.qname, n.Name)
		key = "f:" + n.MangledName
		if n.MangledName == "" {
			key = "f:" + qname + "|" + sig
		}
		kind := map[string]string{"CXXMethodDecl": "method", "CXXConstructorDecl": "constructor",
			"CXXDestructorDecl": "destructor", "CXXConversionDecl": "method"}[n.Kind]
		if kind == "" {
			kind = "function"
		}
		attrs := map[string]bool{}
		for k, v := range map[string]bool{"virtual": n.Virtual, "pure": n.Pure, "static": n.StorageClass == "static",
			"const": hasSuffixConst(sig), "constexpr": n.Constexpr} {
			if v {
				attrs[k] = true
			}
		}
		if !x.declare(n, key, kind, n.Name, sc, attrs, sig) {
			return
		}
		x.signature(n, key, sc.qname, kind)
	}
	x.ids[n.ID] = key
	// A declaration and its definition may each carry the comment or the
	// parameter names; the builder keeps the fullest.
	note := docNote{Key: key, Doc: docOf(n), Params: paramsOf(n)}
	if site, ok := x.path(n.Pos); ok {
		note.File = site.File
	}
	for _, c := range n.Inner {
		note.Body = note.Body || (c != nil && c.Kind == "CompoundStmt")
	}
	x.res.Notes = append(x.res.Notes, note)
	if note.Body && cert != graph.Instantiated {
		x.definition(n, key)
	}
	for _, c := range n.Inner {
		if c != nil && (c.Kind == "CompoundStmt" || c.Kind == "CXXCtorInitializer") {
			x.jobs = append(x.jobs, bodyJob{node: n, key: key, cert: cert, scope: sc.qname})
			break
		}
	}
}

/**
 * signature queues the ownership relations a function's parameters and
 * return type imply.
 *
 * @param n The function declaration.
 * @param key The function's entity key.
 * @param scope The scope the types were written in.
 * @param kind The entity kind.
 */
func (x *extractor) signature(n *Node, key, scope, kind string) {
	for _, c := range n.Inner {
		if c != nil && c.Kind == "ParmVarDecl" {
			x.typeUses(key, scope, c.Pos, x.cfg.Ownership.SignatureUses(ParseType(c.Type.Text()), "param"))
		}
	}
	if kind != "constructor" && kind != "destructor" {
		if rt := returnType(n.Type.Text()); rt != "" && rt != "void" {
			x.typeUses(key, scope, n.Pos, x.cfg.Ownership.SignatureUses(ParseType(rt), "return"))
		}
	}
}

/**
 * functionTemplate declares a function template. Its first function child is
 * the pattern; the rest are instantiations, whose bodies are analysed with
 * the Instantiated certainty because only they have resolved calls.
 *
 * @param n The template declaration.
 * @param sc The enclosing scope.
 */
func (x *extractor) functionTemplate(n *Node, sc scopeFrame) {
	var pattern *Node
	for _, c := range n.Inner {
		if c != nil && isFunction(c.Kind) {
			pattern = c
			break
		}
	}
	if pattern == nil {
		return
	}
	key := "t:" + qualify(sc.qname, n.Name) + "|" + pattern.Type.QualType
	if !x.declare(pattern, key, "function-template", n.Name, sc, map[string]bool{"template": true}, pattern.Type.QualType) {
		return
	}
	x.signature(pattern, key, sc.qname, "function")
	cert := graph.Exact
	for _, c := range n.Inner {
		if c == nil || !isFunction(c.Kind) {
			continue
		}
		x.function(c, sc, key, cert)
		cert = graph.Instantiated // everything after the pattern is an instantiation
	}
}

/**
 * body analyses a function's body and constructor initializers.
 *
 * @param j The job.
 */
func (x *extractor) body(j bodyJob) {
	for _, c := range j.node.Inner {
		if c == nil {
			continue
		}
		switch c.Kind {
		case "CXXCtorInitializer":
			pos := j.node.Pos // initializers have no location of their own
			if len(c.Inner) > 0 && c.Inner[0] != nil && c.Inner[0].Begin.File != "" {
				pos = c.Inner[0].Begin
			}
			if c.AnyInit != nil {
				if f, ok := x.ids[c.AnyInit.ID]; ok {
					x.rel("writes", j.key, f, j.cert, nil, pos)
				}
			}
			for _, e := range c.Inner {
				if c.BaseInit != nil && e != nil && e.Kind == "CXXConstructExpr" {
					for _, a := range e.Inner { // the base's construction is not a creation
						x.visit(a, j.key, j.cert, j.scope, modeRead)
					}
					continue
				}
				x.visit(e, j.key, j.cert, j.scope, modeRead)
			}
		case "CompoundStmt":
			x.visit(c, j.key, j.cert, j.scope, modeRead)
		}
	}
}

/**
 * rel records one resolved relation occurrence.
 *
 * @param kind The relation kind.
 * @param from The source entity key.
 * @param to The target entity key.
 * @param cert The certainty.
 * @param d The detail map.
 * @param pos Where it occurs.
 */
func (x *extractor) rel(kind, from, to, cert string, d map[string]string, pos Pos) {
	site, ok := x.path(pos)
	if !ok || from == to {
		return
	}
	x.res.Occs = append(x.res.Occs, occ{kind, from, to, cert, d, site, pos.Col})
}

/**
 * isAssignOp reports whether an overloaded operator name assigns to its
 * first operand.
 *
 * @param name The callee name, e.g. "operator=".
 * @return True for assignment operators.
 */
func isAssignOp(name string) bool {
	switch name {
	case "operator=", "operator+=", "operator-=", "operator*=", "operator/=", "operator%=",
		"operator&=", "operator|=", "operator^=", "operator<<=", "operator>>=":
		return true
	}
	return false
}

/**
 * unwrap strips casts and parentheses from an expression.
 *
 * @param n The expression.
 * @return The expression inside.
 */
func unwrap(n *Node) *Node {
	for n != nil && len(n.Inner) == 1 && (n.Kind == "ImplicitCastExpr" || n.Kind == "ParenExpr" || n.Kind == "CStyleCastExpr") {
		n = n.Inner[0]
	}
	return n
}

/**
 * visit walks an expression or statement, recording what it calls, creates,
 * reads and writes.
 *
 * @param n The node.
 * @param owner The entity key of the function being analysed.
 * @param cert The certainty of relations found.
 * @param scope The function's scope, for resolving type names.
 * @param mode modeRead or modeWrite (or both) for a variable reference.
 */
func (x *extractor) visit(n *Node, owner, cert, scope string, mode int) {
	if n == nil {
		return
	}
	in := n.Inner
	each := func(nodes []*Node, m int) {
		for _, c := range nodes {
			x.visit(c, owner, cert, scope, m)
		}
	}
	switch n.Kind {
	case "BinaryOperator":
		if n.OpCode == "=" && len(in) == 2 {
			x.visit(in[0], owner, cert, scope, modeWrite)
			x.visit(in[1], owner, cert, scope, modeRead)
			return
		}
	case "CompoundAssignOperator":
		if len(in) == 2 {
			x.visit(in[0], owner, cert, scope, modeRead|modeWrite)
			x.visit(in[1], owner, cert, scope, modeRead)
			return
		}
	case "UnaryOperator":
		if (n.OpCode == "++" || n.OpCode == "--") && len(in) == 1 {
			x.visit(in[0], owner, cert, scope, modeRead|modeWrite)
			return
		}
	case "ImplicitCastExpr", "ParenExpr", "ExprWithCleanups", "MaterializeTemporaryExpr", "CXXBindTemporaryExpr":
		each(in, mode)
		return
	case "CallExpr":
		x.call(n, owner, cert, scope)
		return
	case "CXXMemberCallExpr":
		if len(in) > 0 {
			if m := unwrap(in[0]); m != nil && m.Kind == "MemberExpr" {
				x.callTo(m.ReferencedMemberDecl, owner, cert, n.Pos)
				each(m.Inner, objectMode(m.Inner, m.IsArrow))
			} else {
				x.unresolved(n.Pos)
				x.visit(in[0], owner, cert, scope, modeRead)
			}
			for _, a := range in[1:] {
				x.visit(a, owner, cert, scope, argMode(a))
			}
		}
		return
	case "CXXOperatorCallExpr":
		x.operatorCall(n, owner, cert, scope)
		return
	case "DeclRefExpr":
		if n.ReferencedDecl != nil {
			x.access(n.ReferencedDecl.ID, owner, cert, mode, n.Pos)
		}
		return
	case "MemberExpr":
		x.access(n.ReferencedMemberDecl, owner, cert, mode, n.Pos)
		// Changing a.b changes a, unless a is reached through a pointer.
		if n.IsArrow {
			each(in, modeRead)
		} else {
			each(in, modeRead|mode&modeWrites)
		}
		return
	case "CXXNewExpr":
		x.creates(n.Type.Text(), owner, cert, scope, n.Pos, "new")
		for _, c := range in {
			if c != nil && c.Kind == "CXXConstructExpr" {
				each(c.Inner, modeRead) // the allocation already counts as the creation
			} else {
				x.visit(c, owner, cert, scope, modeRead)
			}
		}
		return
	case "CXXConstructExpr", "CXXTemporaryObjectExpr":
		x.creates(n.Type.Text(), owner, cert, scope, n.Pos, "value")
	case "VarDecl":
		for _, name := range ParseType(n.Type.Text()).Names() {
			x.typeUses(owner, scope, n.Pos, []Use{{"uses-type", name, detail("role", "local"), graph.Exact}})
		}
	case "UnresolvedLookupExpr", "UnresolvedMemberExpr", "CXXDependentScopeMemberExpr":
		x.unresolved(n.Pos)
	}
	each(in, modeRead)
}

/**
 * call handles a function call expression.
 *
 * @param n The CallExpr.
 * @param owner The calling function's key.
 * @param cert The certainty of relations found.
 * @param scope The caller's scope.
 */
func (x *extractor) call(n *Node, owner, cert, scope string) {
	if len(n.Inner) == 0 {
		return
	}
	callee := unwrap(n.Inner[0])
	if callee != nil && callee.Kind == "DeclRefExpr" && callee.ReferencedDecl != nil {
		switch callee.ReferencedDecl.Name {
		case "make_unique", "make_shared", "make_unique_for_overwrite", "make_shared_for_overwrite":
			x.creates(n.Type.Text(), owner, cert, scope, n.Pos, callee.ReferencedDecl.Name)
		default:
			x.callTo(callee.ReferencedDecl.ID, owner, cert, n.Pos)
		}
	} else {
		if callee != nil && (callee.Kind == "UnresolvedLookupExpr" || callee.Kind == "CXXDependentScopeMemberExpr" || callee.Kind == "UnresolvedMemberExpr") {
			x.unresolved(n.Pos)
		}
		x.visit(n.Inner[0], owner, cert, scope, modeRead)
	}
	for _, a := range n.Inner[1:] {
		x.visit(a, owner, cert, scope, argMode(a))
	}
}

/**
 * argMode works out what a call may do to one of its arguments. A variable
 * or field passed as it is, with no conversion around it, is bound to a
 * reference that is not const (passing by value, or by const reference,
 * always shows a conversion in clang's tree), so the call may change it, as
 * std::move or a swap does.
 *
 * @param a The argument expression.
 * @return modeRead, with modeMaybeWrite when the call may change it.
 */
func argMode(a *Node) int {
	if a != nil && (a.Kind == "MemberExpr" || a.Kind == "DeclRefExpr") {
		return modeRead | modeMaybeWrite
	}
	return modeRead
}

/**
 * operatorCall handles an overloaded operator call, treating assignment
 * operators as writes to their first operand.
 *
 * @param n The CXXOperatorCallExpr.
 * @param owner The calling function's key.
 * @param cert The certainty of relations found.
 * @param scope The caller's scope.
 */
func (x *extractor) operatorCall(n *Node, owner, cert, scope string) {
	if len(n.Inner) == 0 {
		return
	}
	name := ""
	if callee := unwrap(n.Inner[0]); callee != nil && callee.Kind == "DeclRefExpr" && callee.ReferencedDecl != nil {
		name = callee.ReferencedDecl.Name
		x.callTo(callee.ReferencedDecl.ID, owner, cert, n.Pos)
	}
	for i, a := range n.Inner[1:] {
		mode := modeRead
		if i == 0 && isAssignOp(name) {
			mode = modeWrite
			if name != "operator=" {
				mode |= modeRead
			}
		} else if i == 0 {
			mode = objectMode(n.Inner[1:2], false)
		}
		x.visit(a, owner, cert, scope, mode)
	}
}

/**
 * objectMode works out what a member function call does to the object it is
 * called on. Clang marks a call to a const member function by converting the
 * object to const (a NoOp cast); without that mark the function may change
 * the object. An object reached through a pointer is not itself changed.
 *
 * @param object The object expression, as the only element, or none.
 * @param arrow Whether the object is reached through ->.
 * @return modeRead, with modeMaybeWrite when the call may change the object.
 */
func objectMode(object []*Node, arrow bool) int {
	if arrow || len(object) == 0 || object[0] == nil {
		return modeRead
	}
	o := object[0]
	if o.Kind == "ImplicitCastExpr" && o.CastKind == "NoOp" && o.Type != nil && strings.HasPrefix(o.Type.QualType, "const ") {
		return modeRead
	}
	if o.Type != nil && strings.HasPrefix(o.Type.QualType, "const ") {
		return modeRead
	}
	return modeRead | modeMaybeWrite
}

/**
 * unresolved notes a call whose callee clang could not resolve, typically
 * because it depends on a template parameter.
 *
 * @param pos Where the call is.
 */
func (x *extractor) unresolved(pos Pos) {
	if site, ok := x.path(pos); ok {
		x.res.Unresolved = append(x.res.Unresolved, fmt.Sprintf("%s:%d:%d", site.File, site.Line, pos.Col))
	}
}

/**
 * callTo records a call to a project function, ignoring callees that are
 * not project entities (the standard library, for instance).
 *
 * @param id The callee's clang id.
 * @param owner The caller's key.
 * @param cert The certainty.
 * @param pos Where the call is.
 */
func (x *extractor) callTo(id, owner, cert string, pos Pos) {
	if to, ok := x.ids[id]; ok && isCallable(x.kinds[to]) {
		x.rel("calls", owner, to, cert, nil, pos)
	}
}

/**
 * isCallable reports whether an entity kind can be called.
 *
 * @param kind The entity kind.
 * @return True for functions, methods, constructors, destructors and templates.
 */
func isCallable(kind string) bool {
	switch kind {
	case "function", "method", "constructor", "destructor", "function-template":
		return true
	}
	return false
}

/**
 * access records a read or write of a project variable or field.
 *
 * @param id The variable's clang id.
 * @param owner The accessing function's key.
 * @param cert The certainty.
 * @param mode modeRead, modeWrite and/or modeMaybeWrite; a possible write
 *        is recorded with certainty possible and via=call.
 * @param pos Where the access is.
 */
func (x *extractor) access(id, owner, cert string, mode int, pos Pos) {
	to, ok := x.ids[id]
	if !ok || (x.kinds[to] != "field" && x.kinds[to] != "variable") {
		return
	}
	if mode&modeRead != 0 {
		x.rel("reads", owner, to, cert, nil, pos)
	}
	if mode&modeWrite != 0 {
		x.rel("writes", owner, to, cert, nil, pos)
	} else if mode&modeMaybeWrite != 0 {
		x.rel("writes", owner, to, graph.Possible, map[string]string{"via": "call"}, pos)
	}
}

/**
 * creates queues a "creates" relation from a function to each project type
 * named in the created type.
 *
 * @param typeText The type of the creating expression.
 * @param owner The creating function's key.
 * @param cert The certainty.
 * @param scope The function's scope.
 * @param pos Where the creation is.
 * @param via new, value, make_unique or make_shared.
 */
func (x *extractor) creates(typeText, owner, cert, scope string, pos Pos, via string) {
	site, ok := x.path(pos)
	if !ok || x.kinds[owner] == "field" {
		return // a field's initializer is already described by its ownership
	}
	t := ParseType(typeText)
	switch name := normName(t.Name); {
	case x.cfg.Ownership.Unique[name], x.cfg.Ownership.Shared[name], x.cfg.Ownership.Weak[name], x.cfg.Ownership.Containers[name]:
		if via == "value" {
			return // constructing a smart pointer or container does not create what it holds
		}
	}
	for _, name := range t.Names() {
		x.res.Pending = append(x.res.Pending, pending{From: owner, Scope: scope, Site: site, Col: pos.Col,
			Use: Use{"creates", name, detail("via", via), cert}})
	}
}
