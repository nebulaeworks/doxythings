package main

import (
	"regexp"
	"strings"
)

/**
 * DocBlock is a documentation comment found in the source.
 */
type DocBlock struct {
	/** Start is the offset of the opening delimiter. */
	Start int
	/** End is the offset just past the closing delimiter. */
	End int
	/** Text is the comment as written. */
	Text string
}

/**
 * DocTags are the types a doc comment declares with JSDoc tags.
 */
type DocTags struct {
	/** Params maps a parameter name to its declared type. */
	Params map[string]string
	/** Return is the declared result type, or "". */
	Return string
	/** HasReturn says whether the comment documents a result at all. */
	HasReturn bool
	/** Type is the type declared with `@type`, or "". */
	Type string
}

/**
 * modifiers are the words that may sit between a doc comment and the name
 * of the declaration it documents.
 */
var modifiers = []string{"static", "async", "get", "set", "function", "default"}

/**
 * isWordByte reports whether a byte can be part of an identifier.
 *
 * @param b The byte.
 * @return True for letters, digits, underscore and dollar.
 */
func isWordByte(b byte) bool {
	return b == '_' || b == '$' || (b >= '0' && b <= '9') || (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z')
}

/**
 * balanced returns the text of a {...} group at the start of s, with its
 * braces, allowing nested braces.
 *
 * @param s Text starting with an opening brace.
 * @return The group and true, or "" and false when s does not start with a
 * complete group.
 */
func balanced(s string) (string, bool) {
	if !strings.HasPrefix(s, "{") {
		return "", false
	}
	depth := 0
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				return s[:i+1], true
			}
		}
	}
	return "", false
}

/**
 * tagRe finds the doc tags that can carry a JSDoc type.
 */
var tagRe = regexp.MustCompile(`@(param|arg|argument|returns?|type|throws?|yields?|property|prop)\b`)

/**
 * optionalName matches JSDoc's [name] and [name=default] parameter syntax.
 */
var optionalName = regexp.MustCompile(`^\[\s*([\w$.]+)\s*(?:=[^\]]*)?\]`)

/**
 * ParseTags reads the types a doc comment declares.
 *
 * @param doc The comment as written.
 * @return The declared types.
 */
func ParseTags(doc string) DocTags {
	t := DocTags{Params: map[string]string{}}
	for _, line := range strings.Split(doc, "\n") {
		loc := tagRe.FindStringSubmatchIndex(line)
		if loc == nil {
			continue
		}
		tag, rest := line[loc[2]:loc[3]], strings.TrimSpace(line[loc[1]:])
		typ := ""
		if g, ok := balanced(rest); ok {
			typ, rest = g[1:len(g)-1], strings.TrimSpace(rest[len(g):])
		}
		switch tag {
		case "param", "arg", "argument":
			if m := optionalName.FindStringSubmatch(rest); m != nil {
				rest = m[1]
			}
			if f := strings.Fields(rest); len(f) > 0 && typ != "" {
				t.Params[f[0]] = typ
			}
		case "return", "returns":
			t.HasReturn, t.Return = true, typ
		case "type":
			t.Type = typ
		}
	}
	return t
}

/**
 * CleanDoc rewrites a doc comment for Doxygen: it removes the JSDoc types
 * from the param, return and type tags, which Doxygen would otherwise misread
 * (the types go into the declaration instead), and turns the returns tag into
 * the return tag and the fileoverview tag into the file tag. The number of
 * lines never changes.
 *
 * @param doc The comment as written.
 * @return The comment for Doxygen.
 */
func CleanDoc(doc string) string {
	lines := strings.Split(doc, "\n")
	for i, line := range lines {
		loc := tagRe.FindStringSubmatchIndex(line)
		if loc != nil {
			tag := line[loc[2]:loc[3]]
			rest := strings.TrimSpace(line[loc[1]:])
			if g, ok := balanced(rest); ok {
				rest = strings.TrimSpace(rest[len(g):])
			}
			head := strings.TrimRight(line[:loc[0]], " ")
			switch tag {
			case "param", "arg", "argument":
				if m := optionalName.FindStringSubmatch(rest); m != nil {
					rest = m[1] + rest[len(m[0]):]
				}
				line = head + " @param " + rest
			case "return", "returns":
				line = head + " @return " + rest
			case "type":
				line = strings.TrimRight(head, " ")
				if !strings.HasSuffix(strings.TrimSpace(line), "*") && strings.TrimSpace(line) == "" {
					line = " *"
				}
				if rest != "" {
					line += " " + rest
				}
			}
			line = strings.TrimRight(line, " ")
			if strings.TrimSpace(line) == "/**" || strings.TrimSpace(line) == "" {
				line = strings.TrimSpace(line)
			}
		}
		lines[i] = strings.ReplaceAll(line, "@fileoverview", "@file")
	}
	return strings.Join(lines, "\n")
}
