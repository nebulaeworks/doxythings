package clangast

import (
	"os"
	"path/filepath"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * bodyRec is what the adapter learns from a function's definition.
 */
type bodyRec struct {
	/** Key is the function's entity key. */
	Key string
	/** Def is where the definition is, from its first line to its closing brace. */
	Def graph.Location
	/** Metrics measure the body. */
	Metrics graph.Metrics
	/** Flow is the body's control flow. */
	Flow []graph.FlowStep
}

/**
 * apply stores what a definition says on its entity.
 *
 * @param e The function's entity.
 */
func (d bodyRec) apply(e *graph.Entity) {
	def, m := d.Def, d.Metrics
	e.Def, e.Metrics, e.Flow = &def, &m, d.Flow
}

/**
 * definition records a function definition in the project: where it is,
 * how complex it is and its control flow. Template instantiations are
 * skipped by the caller: their bodies are the pattern's.
 *
 * @param n The function declaration with a body.
 * @param key The function's entity key.
 */
func (x *extractor) definition(n *Node, key string) {
	begin, ok := x.path(n.Begin)
	if !ok {
		return
	}
	rec := bodyRec{Key: key, Def: graph.Location{File: begin.File, Line: begin.Line}}
	if end, ok := x.path(n.End); ok && end.File == begin.File {
		rec.Def.EndLine = end.Line
	}
	var body *Node
	for _, c := range n.Inner {
		if c != nil && c.Kind == "CompoundStmt" {
			body = c
		}
	}
	if body != nil {
		f := flower{file: n.Begin.File, base: n.Begin.Offset - (n.Begin.Col - 1), src: x.source(n.Begin.File)}
		rec.Flow = f.steps(body.Inner)
		m := measurer{}
		m.walk(body, 0)
		rec.Metrics = graph.Metrics{Complexity: 1 + m.decisions, Depth: m.depth}
	}
	x.res.Bodies = append(x.res.Bodies, rec)
}

/**
 * measurer counts a body's decisions and its deepest nesting.
 */
type measurer struct {
	/** decisions is the number of decision points seen. */
	decisions int
	/** depth is the deepest nesting of control statements seen. */
	depth int
}

/**
 * walk measures a statement or expression and everything inside it, except
 * lambdas, which are functions of their own, and code from a macro
 * expansion, which is measured as written: one use of the macro.
 *
 * @param n The node.
 * @param depth How many control statements enclose it.
 */
func (m *measurer) walk(n *Node, depth int) {
	if n == nil || n.Kind == "LambdaExpr" || n.Begin.Macro {
		return
	}
	nests := false
	switch n.Kind {
	case "IfStmt", "ForStmt", "CXXForRangeStmt", "WhileStmt", "DoStmt", "CXXCatchStmt":
		m.decisions++
		nests = true
	case "SwitchStmt", "CXXTryStmt":
		nests = true
	case "CaseStmt", "ConditionalOperator", "BinaryConditionalOperator":
		m.decisions++
	case "BinaryOperator":
		if n.OpCode == "&&" || n.OpCode == "||" {
			m.decisions++
		}
	}
	inner := depth
	if nests {
		inner++
		if inner > m.depth {
			m.depth = inner
		}
	}
	for i, c := range n.Inner {
		if n.Kind == "IfStmt" && n.HasElse && i == len(n.Inner)-1 && c != nil && c.Kind == "IfStmt" {
			m.walk(c, depth) // else if: a chain, not a deeper level
			continue
		}
		if n.Kind == "CXXTryStmt" && c != nil && c.Kind == "CXXCatchStmt" {
			m.walk(c, depth) // a handler sits beside its try block, not inside it
			continue
		}
		m.walk(c, inner)
	}
}

/**
 * flower turns statements into flow steps.
 */
type flower struct {
	/** file is the file the function is defined in, as clang names it. */
	file string
	/** base is the byte offset of the start of the definition's first line. */
	base int
	/** src is the file's content, or nil when it cannot be read. */
	src []byte
}

/**
 * span locates the text from the start of one node to the end of another.
 *
 * @param from The first node.
 * @param to The last node.
 * @return The [from, to) offsets relative to base, or nil when either end
 * is outside the function's file.
 */
func (f flower) span(from, to *Node) []int {
	if from == nil || to == nil || from.Begin.File != f.file || to.End.File != f.file {
		return nil
	}
	return f.offsets(from.Begin.Offset, f.end(to.End))
}

/**
 * end returns the offset just past a node's last token. When the token
 * comes from a macro, clang reports the macro's name, so the end is found
 * in the source: past the name and its parenthesised arguments.
 *
 * @param p The node's end position.
 * @return The offset.
 */
func (f flower) end(p Pos) int {
	if !p.Macro || p.Offset >= len(f.src) {
		return p.Offset + p.TokLen
	}
	return macroEnd(f.src, p.Offset)
}

/**
 * head locates the text from the start of a statement to the start of the
 * part inside it, such as "if (x > 0) " before a branch.
 *
 * @param stmt The statement.
 * @param inner The part inside.
 * @return The offsets, or nil when either is outside the function's file.
 */
func (f flower) head(stmt, inner *Node) []int {
	if stmt == nil || inner == nil || stmt.Begin.File != f.file || inner.Begin.File != f.file {
		return nil
	}
	return f.offsets(stmt.Begin.Offset, inner.Begin.Offset)
}

/**
 * offsets makes a span relative to base, or nil when it is empty or before
 * the function.
 *
 * @param from The absolute start.
 * @param to The absolute end.
 * @return The span.
 */
func (f flower) offsets(from, to int) []int {
	if from < f.base || to <= from {
		return nil
	}
	return []int{from - f.base, to - f.base}
}

/**
 * children returns a node's children, dropping the empty ones clang writes
 * for optional parts left out, such as a for loop without a condition.
 *
 * @param n The node.
 * @return The children present.
 */
func children(n *Node) []*Node {
	var out []*Node
	for _, c := range n.Inner {
		if c != nil && c.Kind != "" {
			out = append(out, c)
		}
	}
	return out
}

/**
 * steps turns a sequence of statements into flow steps, joining runs of
 * plain statements into one "do" step.
 *
 * @param stmts The statements.
 * @return The steps.
 */
func (f flower) steps(stmts []*Node) []graph.FlowStep {
	var out []graph.FlowStep
	var run []*Node
	flush := func() {
		if len(run) > 0 {
			out = append(out, graph.FlowStep{Kind: "do", Span: f.span(run[0], run[len(run)-1])})
			run = nil
		}
	}
	for _, s := range stmts {
		if s == nil || s.Kind == "" || s.Kind == "NullStmt" {
			continue
		}
		if s.Kind == "CompoundStmt" {
			flush()
			out = append(out, f.steps(s.Inner)...)
			continue
		}
		step, ok := f.step(s)
		if !ok {
			run = append(run, s)
			continue
		}
		flush()
		out = append(out, step)
	}
	flush()
	return out
}

/**
 * body turns a statement used as a branch or loop body into steps.
 *
 * @param n The statement, usually a block.
 * @return The steps.
 */
func (f flower) body(n *Node) []graph.FlowStep {
	if n == nil {
		return nil
	}
	if n.Kind == "CompoundStmt" {
		return f.steps(n.Inner)
	}
	return f.steps([]*Node{n})
}

/**
 * step turns one control statement into a flow step.
 *
 * @param n The statement.
 * @return The step, and false when n is a plain statement or comes from a
 * macro expansion.
 */
func (f flower) step(n *Node) (graph.FlowStep, bool) {
	if n.Begin.Macro {
		return graph.FlowStep{}, false // shown as written: one use of a macro
	}
	kids := children(n)
	last := func() *Node {
		if len(kids) == 0 {
			return nil
		}
		return kids[len(kids)-1]
	}
	switch n.Kind {
	case "IfStmt":
		then, els := last(), (*Node)(nil)
		if n.HasElse && len(kids) >= 2 {
			then, els = kids[len(kids)-2], kids[len(kids)-1]
		}
		s := graph.FlowStep{Kind: "if", Span: f.head(n, then), Body: f.body(then)}
		if els != nil {
			s.Else = f.body(els)
		}
		return s, true
	case "ForStmt", "WhileStmt":
		kind := map[string]string{"ForStmt": "for", "WhileStmt": "while"}[n.Kind]
		return graph.FlowStep{Kind: kind, Span: f.head(n, last()), Body: f.body(last())}, true
	case "CXXForRangeStmt":
		return graph.FlowStep{Kind: "range", Span: f.head(n, last()), Body: f.body(last())}, true
	case "DoStmt":
		if len(kids) < 2 {
			return graph.FlowStep{}, false
		}
		s := graph.FlowStep{Kind: "dowhile", Body: f.body(kids[0])}
		if kids[0].End.File == f.file && n.End.File == f.file {
			s.Span = f.offsets(f.end(kids[0].End), f.end(n.End))
		}
		return s, true
	case "SwitchStmt":
		return f.switchStep(n, last()), true
	case "CXXTryStmt":
		s := graph.FlowStep{Kind: "try"}
		for _, c := range kids {
			if c.Kind == "CXXCatchStmt" {
				handler := children(c)
				var block *Node
				if len(handler) > 0 {
					block = handler[len(handler)-1]
				}
				s.Cases = append(s.Cases, graph.FlowStep{Kind: "catch", Span: f.head(c, block), Body: f.body(block)})
			} else if s.Body == nil {
				s.Span = f.head(n, c)
				s.Body = f.body(c)
			}
		}
		return s, true
	case "ReturnStmt", "BreakStmt", "ContinueStmt", "GotoStmt":
		kind := map[string]string{"ReturnStmt": "return", "BreakStmt": "break",
			"ContinueStmt": "continue", "GotoStmt": "goto"}[n.Kind]
		return graph.FlowStep{Kind: kind, Span: f.span(n, n)}, true
	case "LabelStmt", "AttributedStmt":
		if s := last(); s != nil {
			if step, ok := f.step(s); ok {
				return step, true
			}
		}
	}
	if isThrow(n) {
		return graph.FlowStep{Kind: "throw", Span: f.span(n, n)}, true
	}
	return graph.FlowStep{}, false
}

/**
 * switchStep turns a switch into a step with one case step per group of
 * labels. Clang nests labels written together, "case 1: case 2:", and puts
 * a case's later statements beside it in the switch's block.
 *
 * @param n The switch statement.
 * @param block Its body.
 * @return The step.
 */
func (f flower) switchStep(n, block *Node) graph.FlowStep {
	s := graph.FlowStep{Kind: "switch", Span: f.head(n, block)}
	if block == nil || block.Kind != "CompoundStmt" {
		return s
	}
	var cur *graph.FlowStep
	var stmts []*Node
	flush := func() {
		if cur != nil {
			cur.Body = f.steps(stmts)
			s.Cases = append(s.Cases, *cur)
		}
		cur, stmts = nil, nil
	}
	for _, c := range block.Inner {
		if c == nil || (c.Kind != "CaseStmt" && c.Kind != "DefaultStmt") {
			stmts = append(stmts, c)
			continue
		}
		flush()
		label := c
		for label != nil && (label.Kind == "CaseStmt" || label.Kind == "DefaultStmt") {
			kids := children(label)
			if len(kids) == 0 {
				label = nil
				break
			}
			label = kids[len(kids)-1]
		}
		cur = &graph.FlowStep{Kind: "case", Span: f.head(c, label)}
		if label != nil {
			stmts = append(stmts, label)
		}
	}
	flush()
	return s
}

/**
 * isThrow reports whether a statement is a throw expression, possibly
 * wrapped in the nodes clang adds for temporaries.
 *
 * @param n The statement.
 * @return True for a throw.
 */
func isThrow(n *Node) bool {
	for n != nil {
		switch n.Kind {
		case "CXXThrowExpr":
			return true
		case "ExprWithCleanups", "ParenExpr":
			kids := children(n)
			if len(kids) != 1 {
				return false
			}
			n = kids[0]
		default:
			return false
		}
	}
	return false
}

/**
 * source reads a file function bodies are in, once per unit.
 *
 * @param file The file, as clang names it.
 * @return Its content, or nil when it cannot be read.
 */
func (x *extractor) source(file string) []byte {
	if src, ok := x.sources[file]; ok {
		return src
	}
	path := file
	if !filepath.IsAbs(path) {
		path = filepath.Join(x.dir, path)
	}
	src, _ := os.ReadFile(path)
	x.sources[file] = src
	return src
}

/**
 * macroEnd finds the end of a macro's use: past its name and, when it has
 * them, its parenthesised arguments, skipping brackets inside string and
 * character literals.
 *
 * @param src The source.
 * @param at The offset of the macro's name.
 * @return The offset just past the use.
 */
func macroEnd(src []byte, at int) int {
	i := at
	for i < len(src) && (src[i] == '_' || src[i] >= '0' && src[i] <= '9' ||
		src[i] >= 'a' && src[i] <= 'z' || src[i] >= 'A' && src[i] <= 'Z') {
		i++
	}
	j := i
	for j < len(src) && (src[j] == ' ' || src[j] == '\t' || src[j] == '\n' || src[j] == '\r') {
		j++
	}
	if j >= len(src) || src[j] != '(' {
		return i
	}
	depth := 0
	for ; j < len(src); j++ {
		switch src[j] {
		case '"', '\'':
			q := src[j]
			for j++; j < len(src) && src[j] != q; j++ {
				if src[j] == '\\' {
					j++
				}
			}
		case '(':
			depth++
		case ')':
			depth--
			if depth == 0 {
				return j + 1
			}
		}
	}
	return i
}
