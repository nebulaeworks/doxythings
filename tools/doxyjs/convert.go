package main

import (
	"fmt"
	"regexp"
	"strings"

	"github.com/dop251/goja/ast"
	"github.com/dop251/goja/file"
)

/**
 * Converter rewrites a parsed JavaScript module as C++-shaped declarations,
 * each on the line it occupies in the source.
 */
type Converter struct {
	/** src is the prepared source. */
	src *Source
	/** prog is the parsed program. */
	prog *ast.Program
	/** ns is the namespace the module's declarations go in, or "". */
	ns string
	/** out is the output, one line per source line. */
	out *LineBuffer
	/** emitted records the doc comments already written, by start offset. */
	emitted map[int]bool
	/** firstDecl is the earliest line of a declaration or its doc comment. */
	firstDecl int
}

/**
 * NewConverter returns a converter for a parsed module.
 *
 * @param src The prepared source.
 * @param prog The parsed program.
 * @param ns The namespace for the module's declarations, or "" for none.
 * @return The converter.
 */
func NewConverter(src *Source, prog *ast.Program, ns string) *Converter {
	return &Converter{src: src, prog: prog, ns: ns, out: NewLineBuffer(src.Lines()), emitted: map[int]bool{}}
}

/**
 * Convert produces the C++-shaped text.
 *
 * @return The text, with exactly as many lines as the source.
 */
func (c *Converter) Convert() string {
	if b, ok := c.src.FileDoc(); ok {
		c.emitDoc(b)
	}
	for _, imp := range c.src.Imports {
		open, shut := "\"", "\""
		if !strings.HasPrefix(imp.Spec, ".") && !strings.HasPrefix(imp.Spec, "/") {
			open, shut = "<", ">"
		}
		c.out.Set(imp.Line, "#include "+open+imp.Spec+shut)
	}
	for _, st := range c.prog.Body {
		switch d := st.(type) {
		case *ast.ClassDeclaration:
			c.class(d.Class)
		case *ast.FunctionDeclaration:
			c.function(d.Function, string(d.Function.Name.Name))
		case *ast.LexicalDeclaration:
			c.variables(d.Idx, d.List)
		case *ast.VariableStatement:
			c.variables(d.Var, d.List)
		}
	}
	c.wrapInNamespace()
	return c.out.String()
}

/**
 * off converts a parser index into a byte offset.
 *
 * @param idx The index; the parser numbers a single file from 1.
 * @return The offset into the source text.
 */
func off(idx file.Idx) int { return int(idx) - 1 }

/**
 * lineOf returns the line of a parser index.
 *
 * @param idx The index.
 * @return The 1-based line.
 */
func (c *Converter) lineOf(idx file.Idx) int { return c.src.Line(off(idx)) }

/**
 * text returns the prepared source between two indices.
 *
 * @param a The start.
 * @param b The end.
 * @return The trimmed text.
 */
func (c *Converter) text(a, b file.Idx) string {
	return strings.TrimSpace(c.src.Prepared[off(a):off(b)])
}

/**
 * noteDecl records a line a declaration occupies, to place the namespace
 * above the first of them.
 *
 * @param line The 1-based line.
 */
func (c *Converter) noteDecl(line int) {
	if c.firstDecl == 0 || line < c.firstDecl {
		c.firstDecl = line
	}
}

/**
 * emitDoc writes a doc comment, cleaned for Doxygen, on its own lines.
 *
 * @param b The comment.
 */
func (c *Converter) emitDoc(b DocBlock) {
	if c.emitted[b.Start] {
		return
	}
	c.emitted[b.Start] = true
	line := c.src.Line(b.Start)
	for i, l := range strings.Split(CleanDoc(b.Text), "\n") {
		c.out.Set(line+i, l)
	}
}

/**
 * docFor writes the doc comment of the declaration starting at an offset and
 * returns the types it declares.
 *
 * @param offset Where the declaration starts.
 * @param line The line the declaration is written on.
 * @return The types the comment declares; empty when there is no comment.
 */
func (c *Converter) docFor(offset, line int) DocTags {
	c.noteDecl(line)
	b, ok := c.src.DocBefore(offset)
	if !ok {
		return DocTags{Params: map[string]string{}}
	}
	c.noteDecl(c.src.Line(b.Start))
	c.emitDoc(b)
	return ParseTags(b.Text)
}

/**
 * unsafeName matches the characters an identifier cannot contain.
 */
var unsafeName = regexp.MustCompile(`[^A-Za-z0-9_]`)

/**
 * memberName names a class member the C++ way: private members (written
 * with a leading hash) get a leading underscore instead, and computed or quoted keys are reduced to identifier characters.
 *
 * @param key The member's key.
 * @return The name.
 */
func (c *Converter) memberName(key ast.Expression) string {
	switch k := key.(type) {
	case *ast.Identifier:
		return string(k.Name)
	case *ast.PrivateIdentifier:
		return "_" + string(k.Name)
	}
	n := unsafeName.ReplaceAllString(c.text(key.Idx0(), key.Idx1()), "_")
	return strings.Trim(n, "_")
}

/**
 * simpleLiteral matches the default values worth keeping in a signature.
 */
var simpleLiteral = regexp.MustCompile(`^(-?\d[\d_.]*|'[^'"]*'|"[^'"]*"|true|false|null|undefined)$`)

/**
 * params spells a parameter list with the types the doc comment declares.
 *
 * @param pl The parameter list.
 * @param tags The types the comment declares.
 * @return The C++ parameter list, without parentheses.
 */
func (c *Converter) params(pl *ast.ParameterList, tags DocTags) string {
	if pl == nil {
		return ""
	}
	var out []string
	for i, b := range pl.List {
		name := fmt.Sprintf("arg%d", i)
		if id, ok := b.Target.(*ast.Identifier); ok {
			name = string(id.Name)
		}
		p := CppType(tags.Params[name]) + " " + name
		if b.Initializer != nil {
			if lit := c.text(b.Initializer.Idx0(), b.Initializer.Idx1()); simpleLiteral.MatchString(lit) {
				switch {
				case lit == "null" || lit == "undefined":
					lit = "nullptr"
				case lit[0] == '\'':
					lit = "\"" + lit[1:len(lit)-1] + "\""
				}
				p += " = " + lit
			}
		}
		out = append(out, p)
	}
	if id, ok := pl.Rest.(*ast.Identifier); ok {
		out = append(out, CppType(tags.Params[string(id.Name)])+"... "+string(id.Name))
	}
	return strings.Join(out, ", ")
}

/**
 * resultType picks a callable's C++ result type from its doc comment and
 * its kind.
 *
 * @param tags The types the comment declares.
 * @param kind method, get or set.
 * @param async Whether it is async.
 * @param generator Whether it is a generator.
 * @return The result type.
 */
func resultType(tags DocTags, kind string, async, generator bool) string {
	switch {
	case tags.Return != "":
		return CppType(tags.Return)
	case tags.HasReturn || kind == "get":
		return "any"
	case kind == "set":
		return "void"
	case generator:
		return "Generator"
	case async:
		return "Promise<void>"
	}
	return "void"
}

/**
 * class converts a class and its members.
 *
 * @param cl The class.
 */
func (c *Converter) class(cl *ast.ClassLiteral) {
	if cl.Name == nil {
		return
	}
	line := c.lineOf(cl.Class)
	c.docFor(off(cl.Class), line)
	base := ""
	if cl.SuperClass != nil {
		if t := c.text(cl.SuperClass.Idx0(), cl.SuperClass.Idx1()); regexp.MustCompile(`^[\w$.]+$`).MatchString(t) {
			base = " : public " + strings.ReplaceAll(t, ".", "::")
		}
	}
	name := string(cl.Name.Name)
	c.out.Append(line, "class "+name+base+" {")
	for _, el := range cl.Body {
		switch e := el.(type) {
		case *ast.FieldDefinition:
			c.field(name, e)
		case *ast.MethodDefinition:
			c.method(name, e)
		}
	}
	c.out.Append(c.lineOf(cl.RightBrace), "};")
}

/**
 * access returns the C++ access label and static keyword for a member.
 *
 * @param key The member's key.
 * @param static Whether the member is static.
 * @return "private: " or "public: ", followed by "static " when static.
 */
func access(key ast.Expression, static bool) string {
	a := "public: "
	if _, ok := key.(*ast.PrivateIdentifier); ok {
		a = "private: "
	}
	if static {
		a += "static "
	}
	return a
}

/**
 * field converts a class field. A field holding a function is a method.
 *
 * @param class The class's name.
 * @param e The field.
 */
func (c *Converter) field(class string, e *ast.FieldDefinition) {
	line := c.lineOf(e.Idx)
	tags := c.docFor(off(e.Idx), line)
	name := c.memberName(e.Key)
	switch f := e.Initializer.(type) {
	case *ast.ArrowFunctionLiteral:
		c.out.Append(line, access(e.Key, e.Static)+resultType(tags, "method", false, false)+" "+name+"("+c.params(f.ParameterList, tags)+");")
		return
	case *ast.FunctionLiteral:
		c.out.Append(line, access(e.Key, e.Static)+resultType(tags, "method", f.Async, f.Generator)+" "+name+"("+c.params(f.ParameterList, tags)+");")
		return
	}
	c.out.Append(line, access(e.Key, e.Static)+CppType(tags.Type)+" "+name+";")
}

/**
 * method converts a class method, constructor, getter or setter.
 *
 * @param class The class's name.
 * @param e The method.
 */
func (c *Converter) method(class string, e *ast.MethodDefinition) {
	line := c.lineOf(e.Idx)
	tags := c.docFor(off(e.Idx), line)
	name := c.memberName(e.Key)
	ret := resultType(tags, string(e.Kind), e.Body.Async, e.Body.Generator) + " "
	if name == "constructor" && !e.Static {
		name, ret = class, ""
	}
	c.out.Append(line, access(e.Key, e.Static)+ret+name+"("+c.params(e.Body.ParameterList, tags)+");")
}

/**
 * function converts a free function.
 *
 * @param f The function.
 * @param name The name to declare it under.
 */
func (c *Converter) function(f *ast.FunctionLiteral, name string) {
	line := c.lineOf(f.Function)
	tags := c.docFor(off(f.Function), line)
	c.out.Append(line, resultType(tags, "method", f.Async, f.Generator)+" "+name+"("+c.params(f.ParameterList, tags)+");")
}

/**
 * variables converts top-level const, let and var declarations: a function
 * value becomes a function, anything else a typed constant.
 *
 * @param idx Where the declaration starts.
 * @param list The bindings.
 */
func (c *Converter) variables(idx file.Idx, list []*ast.Binding) {
	for _, b := range list {
		id, ok := b.Target.(*ast.Identifier)
		if !ok {
			continue
		}
		name := string(id.Name)
		line := c.lineOf(idx)
		switch f := b.Initializer.(type) {
		case *ast.ArrowFunctionLiteral:
			tags := c.docFor(off(idx), line)
			c.out.Append(line, resultType(tags, "method", false, false)+" "+name+"("+c.params(f.ParameterList, tags)+");")
		case *ast.FunctionLiteral:
			c.function(f, name)
		default:
			tags := c.docFor(off(idx), line)
			c.out.Append(line, "const "+CppType(tags.Type)+" "+name+";")
		}
	}
}

/**
 * wrapInNamespace opens the module's namespace on the closest free line
 * above its first declaration and closes it after the last. A module with no
 * free line is left outside any namespace.
 */
func (c *Converter) wrapInNamespace() {
	if c.ns == "" || c.firstDecl == 0 {
		return
	}
	for line := c.firstDecl - 1; line >= 1; line-- {
		if c.out.Empty(line) {
			c.out.Set(line, "namespace "+c.ns+" {")
			c.out.Append(c.out.LastUsed(), "}")
			return
		}
	}
}
