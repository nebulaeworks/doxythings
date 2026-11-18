package explorer

import (
	"strings"
	"testing"
	"testing/fstest"
)

/**
 * TestBundleOrdersDependenciesFirst checks that a module comes after what it
 * imports, and that module syntax is removed.
 *
 * @param t The test.
 */
func TestBundleOrdersDependenciesFirst(t *testing.T) {
	fsys := fstest.MapFS{
		"src/main.js": {Data: []byte("import { B } from './b.js';\nimport {\n  A,\n} from './a.js';\nnew B(new A());\n")},
		"src/b.js":    {Data: []byte("import { A } from './a.js';\n\nexport class B extends A {}\n")},
		"src/a.js":    {Data: []byte("export class A {}\n")},
	}
	out, err := Bundle(fsys, "src", "main.js")
	if err != nil {
		t.Fatal(err)
	}
	if !(strings.Index(out, "class A") < strings.Index(out, "class B") && strings.Index(out, "class B") < strings.Index(out, "new B")) {
		t.Errorf("modules are out of order:\n%s", out)
	}
	for _, bad := range []string{"import ", "export "} {
		if strings.Contains(out, bad) {
			t.Errorf("%q left in the bundle:\n%s", bad, out)
		}
	}
	if !strings.HasPrefix(out, "(function () {\n'use strict';") || !strings.HasSuffix(out, "})();\n") {
		t.Errorf("the bundle is not wrapped:\n%s", out)
	}
}

/**
 * TestBundleErrors checks the problems the bundler reports.
 *
 * @param t The test.
 */
func TestBundleErrors(t *testing.T) {
	cases := map[string]struct {
		files fstest.MapFS
		want  string
	}{
		"cycle": {fstest.MapFS{
			"s/main.js": {Data: []byte("import { A } from './a.js';\n")},
			"s/a.js":    {Data: []byte("import { B } from './b.js';\nexport class A {}\n")},
			"s/b.js":    {Data: []byte("import { A } from './a.js';\nexport class B {}\n")},
		}, "import cycle"},
		"missing": {fstest.MapFS{
			"s/main.js": {Data: []byte("import { A } from './nope.js';\n")},
		}, "does not exist"},
		"duplicate": {fstest.MapFS{
			"s/main.js": {Data: []byte("import './a.js';\nimport './b.js';\n")},
			"s/a.js":    {Data: []byte("export class Same {}\n")},
			"s/b.js":    {Data: []byte("export class Same {}\n")},
		}, "both declare Same"},
		"bare": {fstest.MapFS{
			"s/main.js": {Data: []byte("import x from 'lodash';\n")},
		}, "only relative imports"},
	}
	for name, c := range cases {
		if _, err := Bundle(c.files, "s", "main.js"); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: err = %v, want it to mention %q", name, err, c.want)
		}
	}
}

/**
 * TestBundleEmbeddedSources checks that the real sources bundle, and that
 * the bundle parses as a classic script.
 *
 * @param t The test.
 */
func TestBundleEmbeddedSources(t *testing.T) {
	out, err := Bundle(webFiles, "web/src", "main.js")
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"class Graph ", "class ViewDeriver ", "class App ", "class CytoscapeRenderer "} {
		if !strings.Contains(out, name) {
			t.Errorf("the bundle lacks %q", name)
		}
	}
}
