/**
 * Command doxyjs is a Doxygen INPUT_FILTER that lets Doxygen document modern
 * JavaScript.
 *
 * Doxygen's own JavaScript support loses the descriptions, parameter names
 * and private members of ES classes, so doxyjs rewrites one JavaScript file
 * into C++-shaped declarations Doxygen's C++ parser understands, keeping the
 * doc comments:
 *
 *   - a class becomes a class (extends becomes a base class), fields and
 *     methods keep their names and static-ness, private members (written
 *     with a leading hash) become private members with a leading
 *     underscore, getters and setters become overloads;
 *   - functions and top-level constants keep their names;
 *   - JSDoc types written in the doc comments, such as the type in braces
 *     after a param or return tag, move into the declarations (string[]
 *     becomes Array<string>, A|B becomes Union<A, B>), so Doxygen shows
 *     typed signatures; types default to any;
 *   - import statements become include lines, so include and directory
 *     graphs work, and a module's directory becomes its namespace.
 *
 * Each declaration is written on the line it occupies in the JavaScript, so
 * Doxygen's line numbers and source links point at the real code. A
 * namespace is opened on the closest blank line above the first documented
 * declaration; a module without one is left outside any namespace.
 *
 * Usage, in a Doxyfile:
 *
 * 	EXTENSION_MAPPING = js=C++
 * 	FILE_PATTERNS     = *.js
 * 	FILTER_PATTERNS   = *.js=path/to/doxyjs
 *
 * The DOXYJS_ROOT environment variable names the directory namespaces are
 * relative to (default: the current directory).
 */
package main

import (
	"fmt"
	"os"
)

/**
 * main filters the file named by the only argument to standard output.
 */
func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: doxyjs <file.js>")
		os.Exit(2)
	}
	out, err := Filter(os.Args[1])
	if err != nil {
		fmt.Fprintln(os.Stderr, "doxyjs:", err)
		os.Exit(1)
	}
	fmt.Print(out)
}
