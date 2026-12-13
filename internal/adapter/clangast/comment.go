package clangast

import (
	"strings"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * docOf reads the documentation comment clang attached to a declaration and
 * turns it into the graph's language-neutral form: a brief, details,
 * parameters, return value, exceptions and notes. Text keeps a light markup
 * any viewer can show: paragraphs separated by blank lines, `inline code` in
 * backticks and code blocks fenced with three backticks.
 *
 * The brief is the text of a \@brief command when there is one, else the
 * first sentence of the first paragraph, as Doxygen's JAVADOC_AUTOBRIEF reads
 * it; the rest of the paragraphs are the details.
 *
 * @param n The declaration.
 * @return The documentation, or nil when the declaration has no comment.
 */
func docOf(n *Node) *graph.Doc {
	var full *Node
	for _, c := range n.Inner {
		if c != nil && c.Kind == "FullComment" {
			full = c
		}
	}
	if full == nil {
		return nil
	}
	d := &graph.Doc{}
	var paragraphs []string
	for _, c := range full.Inner {
		if c == nil {
			continue
		}
		switch c.Kind {
		case "ParagraphComment":
			if t := inlineText(c); t != "" {
				paragraphs = append(paragraphs, t)
			}
		case "VerbatimBlockComment":
			if c.Name == "internal" {
				d.Internal = joinText(d.Internal, verbatimText(c))
			} else {
				paragraphs = append(paragraphs, codeBlock(c))
			}
		case "VerbatimLineComment":
			if t := strings.TrimSpace(c.Text); t != "" {
				paragraphs = append(paragraphs, t)
			}
		case "ParamCommandComment":
			dir := ""
			if c.Explicit {
				dir = c.Direction
			}
			d.Params = append(d.Params, graph.ParamDoc{Name: c.Param, Text: blockText(c), Dir: dir})
		case "TParamCommandComment":
			d.TParams = append(d.TParams, graph.ParamDoc{Name: c.Param, Text: blockText(c)})
		case "BlockCommandComment":
			text := blockText(c)
			switch c.Name {
			case "brief", "short":
				d.Brief = text
			case "return", "returns", "result":
				d.Returns = text
			case "throw", "throws", "exception":
				typ := ""
				if len(c.Args) > 0 {
					typ = c.Args[0]
				}
				d.Throws = append(d.Throws, graph.ThrowDoc{Type: typ, Text: text})
			default:
				if text != "" {
					d.Notes = append(d.Notes, graph.NoteDoc{Kind: c.Name, Text: text})
				}
			}
		}
	}
	if d.Brief == "" && len(paragraphs) > 0 && !strings.HasPrefix(paragraphs[0], "```") {
		first, rest := firstSentence(paragraphs[0])
		d.Brief = first
		paragraphs = paragraphs[1:]
		if rest != "" {
			paragraphs = append([]string{rest}, paragraphs...)
		}
	}
	d.Details = strings.Join(paragraphs, "\n\n")
	if d.Brief == "" && d.Details == "" && d.Returns == "" && len(d.Params) == 0 &&
		len(d.TParams) == 0 && len(d.Throws) == 0 && len(d.Notes) == 0 && d.Internal == "" {
		return nil
	}
	return d
}

/**
 * verbatimText turns the raw lines of a verbatim block, such as the text
 * after \@internal, into paragraphs: lines run together, and blank lines
 * separate paragraphs.
 *
 * @param v The block.
 * @return The text.
 */
func verbatimText(v *Node) string {
	var paras []string
	var cur []string
	flush := func() {
		if len(cur) > 0 {
			paras = append(paras, strings.Join(cur, " "))
			cur = nil
		}
	}
	for _, c := range v.Inner {
		if c == nil || c.Kind != "VerbatimBlockLineComment" {
			continue
		}
		if t := strings.TrimSpace(c.Text); t != "" {
			cur = append(cur, t)
		} else {
			flush()
		}
	}
	flush()
	return strings.Join(paras, "\n\n")
}

/**
 * joinText joins two pieces of text as paragraphs, skipping empty ones.
 *
 * @param a The first piece.
 * @param b The second piece.
 * @return The joined text.
 */
func joinText(a, b string) string {
	switch {
	case a == "":
		return b
	case b == "":
		return a
	}
	return a + "\n\n" + b
}

/**
 * docAsText flattens documentation into one text, for keeping a whole
 * comment as an implementation note.
 *
 * @param d The documentation.
 * @return The text.
 */
func docAsText(d *graph.Doc) string {
	t := joinText(d.Brief, d.Details)
	for _, p := range d.Params {
		t = joinText(t, "`"+p.Name+"`: "+p.Text)
	}
	for _, p := range d.TParams {
		t = joinText(t, "`"+p.Name+"`: "+p.Text)
	}
	if d.Returns != "" {
		t = joinText(t, "Returns: "+d.Returns)
	}
	for _, th := range d.Throws {
		t = joinText(t, strings.TrimSpace("Throws `"+th.Type+"`: "+th.Text))
	}
	for _, n := range d.Notes {
		t = joinText(t, n.Kind+": "+n.Text)
	}
	return joinText(t, d.Internal)
}

/**
 * inlineText joins the text of a paragraph: plain text, inline commands
 * such as \@c and \@p (code ones in backticks), and nothing of HTML tags.
 *
 * @param p The paragraph.
 * @return The text with its spacing tidied, or "".
 */
func inlineText(p *Node) string {
	var sb strings.Builder
	for _, c := range p.Inner {
		if c == nil {
			continue
		}
		switch c.Kind {
		case "TextComment":
			sb.WriteString(c.Text)
			sb.WriteByte(' ')
		case "InlineCommandComment":
			words := strings.Join(c.Args, " ")
			trail := ""
			if strings.HasSuffix(words, ",") || strings.HasSuffix(words, ".") {
				trail, words = words[len(words)-1:], words[:len(words)-1]
			}
			if c.RenderKind == "monospaced" {
				words = "`" + words + "`"
			}
			sb.WriteString(words + trail)
		}
	}
	return strings.Join(strings.Fields(sb.String()), " ")
}

/**
 * blockText joins the paragraphs inside a block command such as \@param.
 *
 * @param b The command.
 * @return The text.
 */
func blockText(b *Node) string {
	var parts []string
	for _, c := range b.Inner {
		if c != nil && c.Kind == "ParagraphComment" {
			if t := inlineText(c); t != "" {
				parts = append(parts, t)
			}
		}
	}
	return strings.Join(parts, "\n\n")
}

/**
 * codeBlock turns a verbatim block, such as \@code … \@endcode, into a fenced
 * block, keeping its lines but not the margin they share.
 *
 * @param v The block.
 * @return The fenced block.
 */
func codeBlock(v *Node) string {
	var lines []string
	for _, c := range v.Inner {
		if c != nil && c.Kind == "VerbatimBlockLineComment" {
			lines = append(lines, strings.TrimRight(c.Text, " \t"))
		}
	}
	margin := -1
	for _, l := range lines {
		if strings.TrimSpace(l) == "" {
			continue
		}
		indent := len(l) - len(strings.TrimLeft(l, " \t"))
		if margin < 0 || indent < margin {
			margin = indent
		}
	}
	for i, l := range lines {
		if margin > 0 && len(l) >= margin {
			lines[i] = l[margin:]
		}
	}
	return "```\n" + strings.Join(lines, "\n") + "\n```"
}

/**
 * firstSentence splits a paragraph after its first sentence: at the first
 * full stop followed by a space, as Doxygen's autobrief does.
 *
 * @param p The paragraph.
 * @return The first sentence and the rest, which may be "".
 */
func firstSentence(p string) (string, string) {
	if i := strings.Index(p, ". "); i >= 0 {
		return p[:i+1], strings.TrimSpace(p[i+2:])
	}
	return p, ""
}

/**
 * paramsOf lists a function's parameters with their names and types.
 *
 * @param n The function declaration.
 * @return The parameters, in order.
 */
func paramsOf(n *Node) []graph.Param {
	var ps []graph.Param
	for _, c := range n.Inner {
		if c != nil && c.Kind == "ParmVarDecl" {
			typ := ""
			if c.Type != nil {
				typ = c.Type.QualType
			}
			ps = append(ps, graph.Param{Name: c.Name, Type: typ})
		}
	}
	return ps
}
