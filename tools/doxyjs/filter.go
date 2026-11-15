package main

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/dop251/goja/file"
	"github.com/dop251/goja/parser"
)

/**
 * Filter converts one JavaScript file into C++-shaped declarations for
 * Doxygen.
 *
 * @param path The file's path.
 * @return The converted text, with as many lines as the file, or an error
 * when the file cannot be read or parsed.
 */
func Filter(path string) (string, error) {
	text, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	src := NewSource(path, text)
	prog, err := parser.ParseFile(&file.FileSet{}, path, src.Prepared, 0, parser.WithDisableSourceMaps)
	if err != nil {
		return "", fmt.Errorf("%s: %w", path, err)
	}
	return NewConverter(src, prog, namespaceFor(path, os.Getenv("DOXYJS_ROOT"))).Convert(), nil
}

/**
 * namePart matches the characters a namespace name cannot contain.
 */
var namePart = regexp.MustCompile(`[^A-Za-z0-9_]`)

/**
 * namespaceFor derives a module's namespace from its directory, relative to
 * the root, so a directory of related modules becomes one namespace.
 *
 * @param path The module's path.
 * @param root The directory the namespaces are relative to; the current
 * directory when empty.
 * @return The namespace, such as "model" or "ui::panels", or "" when the
 * module is directly in the root or outside it.
 */
func namespaceFor(path, root string) string {
	if root == "" {
		root = "."
	}
	absRoot, err1 := filepath.Abs(root)
	absPath, err2 := filepath.Abs(path)
	if err1 != nil || err2 != nil {
		return ""
	}
	rel, err := filepath.Rel(absRoot, filepath.Dir(absPath))
	if err != nil || rel == "." || strings.HasPrefix(rel, "..") {
		return ""
	}
	var parts []string
	for _, p := range strings.Split(filepath.ToSlash(rel), "/") {
		p = namePart.ReplaceAllString(p, "_")
		if p != "" && p[0] >= '0' && p[0] <= '9' {
			p = "_" + p
		}
		parts = append(parts, p)
	}
	return strings.Join(parts, "::")
}
