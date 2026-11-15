package clangast

import (
	"strings"
	"unicode"
)

/**
 * TypeExpr is a C++ type parsed from clang's text, just far enough to tell
 * what a type owns or borrows.
 */
type TypeExpr struct {
	/** Name is the type's name, qualified as clang printed it. */
	Name string
	/** Args are the template arguments that are types. */
	Args []TypeExpr
	/** Pointers is the number of pointer levels. */
	Pointers int
	/** Ref is 0 for none, 1 for an lvalue reference, 2 for an rvalue reference. */
	Ref int
	/** Const says whether the type is const-qualified. */
	Const bool
	/** Opaque marks text that is not a plain type (function types, values). */
	Opaque bool
}

/**
 * Names returns every type name in the expression, outermost first.
 *
 * @return The names, including those in template arguments.
 */
func (t TypeExpr) Names() []string {
	if t.Opaque || t.Name == "" {
		return nil
	}
	out := []string{t.Name}
	for _, a := range t.Args {
		out = append(out, a.Names()...)
	}
	return out
}

/**
 * typeParser is a recursive-descent parser over the tokens of a type.
 */
type typeParser struct {
	/** toks are the tokens. */
	toks []string
	/** pos is the index of the next token. */
	pos int
}

/**
 * tokenize splits type text into identifiers (with ::), numbers and
 * punctuation.
 *
 * @param s The type text.
 * @return The tokens.
 */
func tokenize(s string) []string {
	var toks []string
	rs := []rune(s)
	for i := 0; i < len(rs); {
		r := rs[i]
		switch {
		case unicode.IsSpace(r):
			i++
		case r == '_' || unicode.IsLetter(r) || unicode.IsDigit(r) || r == ':':
			j := i
			for j < len(rs) && (rs[j] == '_' || rs[j] == ':' || unicode.IsLetter(rs[j]) || unicode.IsDigit(rs[j])) {
				j++
			}
			toks = append(toks, string(rs[i:j]))
			i = j
		case r == '&' && i+1 < len(rs) && rs[i+1] == '&':
			toks = append(toks, "&&")
			i += 2
		default:
			toks = append(toks, string(r))
			i++
		}
	}
	return toks
}

/**
 * peek returns the next token without consuming it.
 *
 * @return The token, or "" at the end.
 */
func (p *typeParser) peek() string {
	if p.pos < len(p.toks) {
		return p.toks[p.pos]
	}
	return ""
}

/**
 * isQualifier reports whether a token is a keyword that precedes or follows
 * a type without being part of its name.
 *
 * @param t The token.
 * @return True for const, volatile, typename and the elaborated-type keywords.
 */
func isQualifier(t string) bool {
	switch t {
	case "const", "volatile", "typename", "struct", "class", "enum", "union", "__restrict", "restrict":
		return true
	}
	return false
}

/**
 * isBuiltinWord reports whether a token is part of a multi-word builtin
 * type such as "unsigned long".
 *
 * @param t The token.
 * @return True for the builtin type words.
 */
func isBuiltinWord(t string) bool {
	switch t {
	case "unsigned", "signed", "long", "short", "int", "char", "double", "float", "bool", "void", "wchar_t":
		return true
	}
	return false
}

/**
 * parseType parses one type: qualifiers, a name with optional template
 * arguments, then pointer and reference suffixes.
 *
 * @return The parsed type; Opaque when the text isn't a plain type.
 */
func (p *typeParser) parseType() TypeExpr {
	var t TypeExpr
	for isQualifier(p.peek()) {
		if p.peek() == "const" {
			t.Const = true
		}
		p.pos++
	}
	tok := p.peek()
	if tok == "" || !(tok[0] == '_' || tok[0] == ':' || unicode.IsLetter(rune(tok[0]))) {
		t.Opaque = true
		p.skipArg()
		return t
	}
	p.pos++
	t.Name = strings.TrimPrefix(tok, "::")
	if isBuiltinWord(tok) {
		for isBuiltinWord(p.peek()) {
			t.Name += " " + p.peek()
			p.pos++
		}
	}
	for {
		if p.peek() == "<" {
			p.pos++
			t.Args = append(t.Args, p.parseArgs()...)
		}
		if strings.HasPrefix(p.peek(), "::") { // member of a template: A<T>::B
			t.Name += p.peek()
			t.Args = nil
			p.pos++
			continue
		}
		break
	}
	for {
		switch p.peek() {
		case "const", "volatile", "__restrict", "restrict":
			p.pos++
		case "*":
			t.Pointers++
			p.pos++
		case "&":
			t.Ref = 1
			p.pos++
		case "&&":
			t.Ref = 2
			p.pos++
		case "(", "[":
			t.Opaque = true
			p.skipArg()
			return t
		default:
			return t
		}
	}
}

/**
 * parseArgs parses template arguments up to the closing >, keeping the ones
 * that are types.
 *
 * @return The type arguments.
 */
func (p *typeParser) parseArgs() []TypeExpr {
	var args []TypeExpr
	for p.peek() != "" && p.peek() != ">" {
		a := p.parseType()
		if !a.Opaque {
			args = append(args, a)
		}
		if p.peek() == "," {
			p.pos++
		} else if p.peek() != ">" {
			p.skipArg()
		}
	}
	if p.peek() == ">" {
		p.pos++
	}
	return args
}

/**
 * skipArg skips tokens to the next top-level comma or closing bracket,
 * stepping over nested brackets.
 */
func (p *typeParser) skipArg() {
	depth := 0
	for p.peek() != "" {
		switch p.peek() {
		case "<", "(", "[":
			depth++
		case ">", ")", "]":
			if depth == 0 {
				return
			}
			depth--
		case ",":
			if depth == 0 {
				return
			}
		}
		p.pos++
	}
}

/**
 * ParseType parses the text of a C++ type.
 *
 * @param s The type text as clang prints it.
 * @return The parsed type.
 */
func ParseType(s string) TypeExpr {
	p := &typeParser{toks: tokenize(s)}
	return p.parseType()
}

/**
 * OwnershipConfig says which library types express ownership.
 */
type OwnershipConfig struct {
	/** Unique names the exclusive-ownership smart pointers. */
	Unique map[string]bool
	/** Shared names the shared-ownership smart pointers. */
	Shared map[string]bool
	/** Weak names the non-owning smart pointers. */
	Weak map[string]bool
	/** Containers names the types that own what they hold. */
	Containers map[string]bool
	/** Ignored names the template arguments that are not held types. */
	Ignored map[string]bool
}

/**
 * set builds a name set.
 *
 * @param names The names.
 * @return A set containing them.
 */
func set(names ...string) map[string]bool {
	m := make(map[string]bool, len(names))
	for _, n := range names {
		m[n] = true
	}
	return m
}

/**
 * DefaultOwnership returns the standard library's ownership types.
 *
 * @return The default configuration.
 */
func DefaultOwnership() OwnershipConfig {
	return OwnershipConfig{
		Unique: set("std::unique_ptr"),
		Shared: set("std::shared_ptr"),
		Weak:   set("std::weak_ptr"),
		Containers: set("std::vector", "std::array", "std::deque", "std::list", "std::forward_list",
			"std::set", "std::multiset", "std::map", "std::multimap", "std::unordered_set",
			"std::unordered_map", "std::unordered_multiset", "std::unordered_multimap",
			"std::optional", "std::pair", "std::tuple", "std::variant", "std::queue", "std::stack"),
		Ignored: set("std::allocator", "std::less", "std::greater", "std::hash", "std::equal_to",
			"std::default_delete", "std::char_traits"),
	}
}

/**
 * normName strips implementation inline namespaces such as std::__1 or
 * std::__cxx11 so names compare equal across standard libraries.
 *
 * @param n A type name.
 * @return The name without inline namespaces.
 */
func normName(n string) string {
	parts := strings.Split(n, "::")
	out := parts[:0]
	for _, p := range parts {
		if strings.HasPrefix(p, "__") && len(out) > 0 && out[0] == "std" {
			continue
		}
		out = append(out, p)
	}
	return strings.Join(out, "::")
}

/**
 * Use is one thing a type says about what it relates to.
 */
type Use struct {
	/** Kind is the relation kind: owns, borrows, transfers or uses-type. */
	Kind string
	/** Name is the related type's name. */
	Name string
	/** Detail holds the relation's mode or via. */
	Detail map[string]string
	/** Certainty is graph.Exact, or graph.Possible for a guess. */
	Certainty string
}

/**
 * detail builds a detail map from key/value pairs, dropping empty values.
 *
 * @param kv Alternating keys and values.
 * @return The map, or nil when empty.
 */
func detail(kv ...string) map[string]string {
	var m map[string]string
	for i := 0; i+1 < len(kv); i += 2 {
		if kv[i+1] == "" {
			continue
		}
		if m == nil {
			m = map[string]string{}
		}
		m[kv[i]] = kv[i+1]
	}
	return m
}

/**
 * FieldUses classifies a member variable's type: what the class owns and
 * what it only borrows.
 *
 * @param t The field's type.
 * @return The ownership relations the type implies.
 */
func (c OwnershipConfig) FieldUses(t TypeExpr) []Use {
	return c.held(t, "")
}

/**
 * held classifies a type that is stored somewhere, recursing into
 * containers and smart pointers.
 *
 * @param t The type.
 * @param container The enclosing container's name, or "".
 * @return The relations.
 */
func (c OwnershipConfig) held(t TypeExpr, container string) []Use {
	if t.Opaque || t.Name == "" || c.Ignored[normName(t.Name)] {
		return nil
	}
	name := normName(t.Name)
	switch {
	case t.Ref > 0:
		return []Use{{"borrows", t.Name, detail("mode", "reference", "container", container), "exact"}}
	case t.Pointers > 0:
		return []Use{{"borrows", t.Name, detail("mode", "pointer", "container", container), "possible"}}
	case c.Unique[name] && len(t.Args) > 0:
		return []Use{{"owns", t.Args[0].Name, detail("mode", "unique", "container", container), "exact"}}
	case c.Shared[name] && len(t.Args) > 0:
		return []Use{{"owns", t.Args[0].Name, detail("mode", "shared", "container", container), "exact"}}
	case c.Weak[name] && len(t.Args) > 0:
		return []Use{{"borrows", t.Args[0].Name, detail("mode", "weak", "container", container), "exact"}}
	case c.Containers[name]:
		var out []Use
		for _, a := range t.Args {
			for _, u := range c.held(a, name) {
				if u.Kind == "owns" && u.Detail["mode"] == "value" {
					u.Detail["mode"] = "container"
				}
				out = append(out, u)
			}
		}
		return out
	}
	return []Use{{"owns", t.Name, detail("mode", "value", "container", container), "exact"}}
}

/**
 * ownershipKind names how a by-value type is held: unique, shared or value.
 *
 * @param t The type.
 * @return unique, shared or value.
 */
func (c OwnershipConfig) ownershipKind(t TypeExpr) string {
	switch name := normName(t.Name); {
	case c.Unique[name]:
		return "unique"
	case c.Shared[name]:
		return "shared"
	}
	return "value"
}

/**
 * target returns the type a smart pointer or plain type refers to.
 *
 * @param t The type.
 * @return The pointee for a smart pointer, else the type itself.
 */
func (c OwnershipConfig) target(t TypeExpr) TypeExpr {
	if (c.Unique[normName(t.Name)] || c.Shared[normName(t.Name)] || c.Weak[normName(t.Name)]) && len(t.Args) > 0 {
		return t.Args[0]
	}
	return t
}

/**
 * SignatureUses classifies a parameter or return type: what a call hands
 * over and what it only lends.
 *
 * @param t The parameter's or result's type.
 * @param role param or return.
 * @return The transfers, borrows and uses-type relations the type implies.
 */
func (c OwnershipConfig) SignatureUses(t TypeExpr, role string) []Use {
	if t.Opaque || t.Name == "" {
		return nil
	}
	tgt := c.target(t)
	var out []Use
	for _, n := range t.Names() {
		if !c.Ignored[normName(n)] && !c.Unique[normName(n)] && !c.Shared[normName(n)] && !c.Weak[normName(n)] && !c.Containers[normName(n)] {
			out = append(out, Use{"uses-type", n, detail("role", role), "exact"})
		}
	}
	switch {
	case t.Ref == 2:
		out = append(out, Use{"transfers", tgt.Name, detail("via", map[string]string{"param": "param-rvalue", "return": "return"}[role], "kind", c.ownershipKind(t)), "exact"})
	case t.Ref == 1:
		out = append(out, Use{"borrows", tgt.Name, detail("mode", "reference", "role", role), "exact"})
	case t.Pointers > 0:
		out = append(out, Use{"borrows", tgt.Name, detail("mode", "pointer", "role", role), "possible"})
	case c.Weak[normName(t.Name)]:
		out = append(out, Use{"borrows", tgt.Name, detail("mode", "weak", "role", role), "exact"})
	default:
		via := "param-value"
		if role == "return" {
			via = "return"
		}
		out = append(out, Use{"transfers", tgt.Name, detail("via", via, "kind", c.ownershipKind(t)), "exact"})
	}
	return out
}
