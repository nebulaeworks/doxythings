package main

import (
	"regexp"
	"strings"
)

/**
 * identifierChars matches the characters a C++ type name cannot contain.
 */
var identifierChars = regexp.MustCompile(`[^A-Za-z0-9_:]`)

/**
 * splitTop splits s at a separator that is not inside any brackets.
 *
 * @param s The text.
 * @param sep The separator byte.
 * @return The parts, trimmed.
 */
func splitTop(s string, sep byte) []string {
	var parts []string
	depth, start := 0, 0
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '<', '(', '[', '{':
			depth++
		case '>', ')', ']', '}':
			depth--
		case sep:
			if depth == 0 {
				parts = append(parts, strings.TrimSpace(s[start:i]))
				start = i + 1
			}
		}
	}
	return append(parts, strings.TrimSpace(s[start:]))
}

/**
 * matchingParen returns the index of the parenthesis closing the one at
 * the start of s.
 *
 * @param s Text starting with an opening parenthesis.
 * @return The index of the closing parenthesis, or -1.
 */
func matchingParen(s string) int {
	depth := 0
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '(':
			depth++
		case ')':
			depth--
			if depth == 0 {
				return i
			}
		}
	}
	return -1
}

/**
 * CppType spells a JSDoc type the C++ way, so Doxygen's C++ parser accepts
 * it: string[] becomes Array<string>, A|B becomes Union<A, B>, ?T becomes T,
 * function types become Function and object literal types become object.
 *
 * @param js The JSDoc type, without braces.
 * @return The C++-shaped type; "any" for an empty type.
 */
func CppType(js string) string {
	s := strings.TrimSpace(js)
	s = strings.TrimSuffix(s, "=")
	s = strings.TrimPrefix(s, "...")
	s = strings.TrimLeft(s, "?!")
	if s == "" || s == "*" {
		return "any"
	}
	if parts := splitTop(s, '|'); len(parts) > 1 {
		for i, p := range parts {
			parts[i] = CppType(p)
		}
		return "Union<" + strings.Join(parts, ", ") + ">"
	}
	switch {
	case strings.HasPrefix(s, "function") || strings.Contains(s, "=>"):
		return "Function"
	case strings.HasPrefix(s, "{"):
		return "object"
	case strings.HasPrefix(s, "'") || strings.HasPrefix(s, "\""):
		return "string"
	case strings.HasPrefix(s, "("):
		if k := matchingParen(s); k > 0 {
			inner, rest := CppType(s[1:k]), strings.TrimSpace(s[k+1:])
			if rest == "[]" {
				return "Array<" + inner + ">"
			}
			return inner
		}
	case strings.HasSuffix(s, "[]"):
		return "Array<" + CppType(s[:len(s)-2]) + ">"
	}
	if i := strings.IndexByte(s, '<'); i > 0 && strings.HasSuffix(s, ">") {
		args := splitTop(s[i+1:len(s)-1], ',')
		for j, a := range args {
			args[j] = CppType(a)
		}
		return cppName(strings.TrimSuffix(s[:i], ".")) + "<" + strings.Join(args, ", ") + ">"
	}
	return cppName(s)
}

/**
 * cppName turns a JSDoc type name into a C++ one: module:path/Name and
 * dotted names become qualified names.
 *
 * @param n The name.
 * @return A name made of letters, digits, underscores and ::.
 */
func cppName(n string) string {
	n = strings.TrimPrefix(n, "module:")
	n = strings.ReplaceAll(n, "/", "::")
	n = strings.ReplaceAll(n, ".", "::")
	n = identifierChars.ReplaceAllString(n, "_")
	if n == "" {
		return "any"
	}
	return n
}
