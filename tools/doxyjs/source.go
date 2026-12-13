package main

import (
	"regexp"
	"sort"
	"strings"
)

/**
 * ImportRef is one module dependency of a source file.
 */
type ImportRef struct {
	/** Spec is the module specifier, e.g. "./rule.js" or "cytoscape". */
	Spec string
	/** Line is the 1-based line the statement starts on. */
	Line int
}

/**
 * Source is one JavaScript file prepared for parsing. Parsers like goja read
 * scripts, not ES modules, so Source blanks the module syntax out with spaces
 * (keeping every newline) and remembers the imports it removed. Offsets and
 * lines in the prepared text are therefore the same as in the original.
 */
type Source struct {
	/** Path is the file's path. */
	Path string
	/** Text is the original text. */
	Text string
	/** Prepared is Text with module syntax blanked out. */
	Prepared string
	/** Imports are the module dependencies, in source order. */
	Imports []ImportRef
	/** lineStarts holds the offset at which each line starts. */
	lineStarts []int
}

/**
 * Patterns for the module syntax goja cannot parse.
 */
var (
	/** importStmt matches an import statement, possibly spanning lines. */
	importStmt = regexp.MustCompile(`(?m)^import\b[^;'"]*(?:from\s*)?['"]([^'"]+)['"][^;\n]*;?`)
	/** exportFrom matches a re-export, which is also a dependency. */
	exportFrom = regexp.MustCompile(`(?m)^export\s+(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*['"]([^'"]+)['"][^;\n]*;?`)
	/** exportList matches an export list with no source, such as "export { a, b };". */
	exportList = regexp.MustCompile(`(?m)^export\s*\{[^}]*\}\s*;?`)
	/** exportKeyword matches the keyword in front of an exported declaration. */
	exportKeyword = regexp.MustCompile(`(?m)^export\s+(?:default\s+)?`)
	/** dynamicImport matches import( and import.meta, which are parsed as calls and members. */
	dynamicImport = regexp.MustCompile(`\bimport\s*(\(|\.meta\b)`)
)

/**
 * NewSource prepares a file for parsing.
 *
 * @param path The file's path.
 * @param text The file's text.
 * @return The prepared source.
 */
func NewSource(path string, text []byte) *Source {
	s := &Source{Path: path, Text: string(text)}
	s.lineStarts = []int{0}
	for i := 0; i < len(s.Text); i++ {
		if s.Text[i] == '\n' {
			s.lineStarts = append(s.lineStarts, i+1)
		}
	}
	prepared := s.Text
	collect := func(re *regexp.Regexp, record bool) {
		for _, m := range re.FindAllStringSubmatchIndex(prepared, -1) {
			if record && len(m) >= 4 {
				s.Imports = append(s.Imports, ImportRef{Spec: prepared[m[2]:m[3]], Line: s.Line(m[0])})
			}
		}
		prepared = re.ReplaceAllStringFunc(prepared, blank)
	}
	collect(importStmt, true)
	collect(exportFrom, true)
	collect(exportList, false)
	prepared = exportKeyword.ReplaceAllStringFunc(prepared, blank)
	prepared = dynamicImport.ReplaceAllStringFunc(prepared, func(m string) string {
		return strings.Replace(m, "import", "imp0rt", 1) // same length, so offsets survive
	})
	s.Prepared = prepared
	sort.Slice(s.Imports, func(i, j int) bool { return s.Imports[i].Line < s.Imports[j].Line })
	return s
}

/**
 * blank replaces every character but newlines with a space.
 *
 * @param s The text.
 * @return Text of the same length and line structure with nothing visible.
 */
func blank(s string) string {
	return strings.Map(func(r rune) rune {
		if r == '\n' {
			return r
		}
		return ' '
	}, s)
}

/**
 * Line returns the 1-based line containing a byte offset.
 *
 * @param off The offset.
 * @return The line number.
 */
func (s *Source) Line(off int) int {
	return sort.Search(len(s.lineStarts), func(i int) bool { return s.lineStarts[i] > off })
}

/**
 * Lines returns how many lines the file has, counting the empty one after a
 * final newline.
 *
 * @return The number of lines.
 */
func (s *Source) Lines() int { return len(s.lineStarts) }

/**
 * DocBefore finds the doc comment that documents the declaration starting
 * at an offset: a block comment starting with two stars, separated from the
 * declaration only by whitespace and modifier words.
 *
 * @param off The offset where the declaration starts.
 * @return The comment, and false when there is none.
 */
func (s *Source) DocBefore(off int) (DocBlock, bool) {
	text := s.Prepared // export keywords are already blanked, so they don't block the scan
	i := off
	for {
		for i > 0 && strings.ContainsRune(" \t\r\n", rune(text[i-1])) {
			i--
		}
		skipped := false
		for _, m := range modifiers {
			if strings.HasSuffix(text[:i], m) && (i-len(m) == 0 || !isWordByte(text[i-len(m)-1])) {
				i -= len(m)
				skipped = true
				break
			}
		}
		if !skipped {
			break
		}
	}
	if i < 4 || text[i-2:i] != "*/" {
		return DocBlock{}, false
	}
	start := strings.LastIndex(text[:i-2], "/*")
	if start < 0 || !strings.HasPrefix(text[start:], "/**") || strings.HasPrefix(text[start:], "/**/") {
		return DocBlock{}, false
	}
	return DocBlock{Start: start, End: i, Text: text[start:i]}, true
}

/**
 * FileDoc finds the file's own documentation: a leading doc comment that
 * contains `@file` or `@fileoverview`.
 *
 * @return The comment, and false when the file has none.
 */
func (s *Source) FileDoc() (DocBlock, bool) {
	t := strings.TrimLeft(s.Prepared, " \t\r\n")
	if strings.HasPrefix(t, "#!") {
		if nl := strings.IndexByte(t, '\n'); nl >= 0 {
			t = strings.TrimLeft(t[nl:], " \t\r\n")
		}
	}
	if !strings.HasPrefix(t, "/**") {
		return DocBlock{}, false
	}
	end := strings.Index(t, "*/")
	if end < 0 {
		return DocBlock{}, false
	}
	block := t[:end+2]
	if !strings.Contains(block, "@file") {
		return DocBlock{}, false
	}
	start := len(s.Prepared) - len(t)
	return DocBlock{Start: start, End: start + len(block), Text: block}, true
}
