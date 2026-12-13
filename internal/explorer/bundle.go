package explorer

import (
	"fmt"
	"io/fs"
	"path"
	"regexp"
	"strings"
)

/**
 * importStmt matches an import statement, which may span lines, and captures
 * the module path.
 */
var importStmt = regexp.MustCompile(`(?m)^import\b[^;'"]*['"]([^'"]+)['"][^;\n]*;[ \t]*\n?`)

/**
 * exportKeyword matches the export keyword in front of a declaration.
 */
var exportKeyword = regexp.MustCompile(`(?m)^export\s+`)

/**
 * topLevelName matches the name a module declares at its top level.
 */
var topLevelName = regexp.MustCompile(`(?m)^(?:class|const|let|var|function)\s+([A-Za-z_$][\w$]*)`)

/**
 * Bundle concatenates a program written as ES modules into one classic
 * script, in dependency order, so it runs from file:// and on any static
 * host without a module loader. It follows the imports from the entry module,
 * removes the import statements and export keywords, and wraps the result in
 * a function so nothing leaks into the page's global scope.
 *
 * Modules share one scope after bundling, so a name declared at the top level
 * of two modules is an error, as are import cycles and missing modules. Only
 * relative imports of .js files are followed.
 *
 * @param fsys The file system holding the sources.
 * @param root The directory of the sources within fsys.
 * @param entry The entry module's path relative to root, such as "main.js".
 * @return The bundled script, or an error naming the problem.
 */
func Bundle(fsys fs.FS, root, entry string) (string, error) {
	b := &bundler{fsys: fsys, root: root, state: map[string]int{}, owner: map[string]string{}}
	if err := b.visit(entry, nil); err != nil {
		return "", err
	}
	return "(function () {\n'use strict';\n" + strings.Join(b.out, "\n") + "})();\n", nil
}

/**
 * bundler holds the state of one Bundle call.
 */
type bundler struct {
	/** fsys is the file system holding the sources. */
	fsys fs.FS
	/** root is the directory of the sources. */
	root string
	/** state is 1 for a module being visited and 2 for one finished. */
	state map[string]int
	/** owner maps a top-level name to the module that declared it. */
	owner map[string]string
	/** out holds the modules' text, dependencies first. */
	out []string
}

/**
 * visit adds a module after the modules it imports.
 *
 * @param module The module's path relative to the root.
 * @param stack The modules being visited, to report a cycle.
 * @return An error for a missing module, a cycle or a duplicate name.
 */
func (b *bundler) visit(module string, stack []string) error {
	switch b.state[module] {
	case 2:
		return nil
	case 1:
		return fmt.Errorf("explorer: import cycle: %s -> %s", strings.Join(stack, " -> "), module)
	}
	b.state[module] = 1
	data, err := fs.ReadFile(b.fsys, path.Join(b.root, module))
	if err != nil {
		return fmt.Errorf("explorer: %s imports a module that does not exist: %w", strings.Join(stack, " -> "), err)
	}
	src := string(data)
	for _, m := range importStmt.FindAllStringSubmatch(src, -1) {
		spec := m[1]
		if !strings.HasPrefix(spec, ".") {
			return fmt.Errorf("explorer: %s imports %q; only relative imports are bundled", module, spec)
		}
		if err := b.visit(path.Join(path.Dir(module), spec), append(stack, module)); err != nil {
			return err
		}
	}
	body := exportKeyword.ReplaceAllString(importStmt.ReplaceAllString(src, ""), "")
	for _, m := range topLevelName.FindAllStringSubmatch(body, -1) {
		if other, dup := b.owner[m[1]]; dup {
			return fmt.Errorf("explorer: %s and %s both declare %s", other, module, m[1])
		}
		b.owner[m[1]] = module
	}
	b.out = append(b.out, "// ---- "+module+" ----\n"+strings.TrimSpace(body)+"\n")
	b.state[module] = 2
	return nil
}
