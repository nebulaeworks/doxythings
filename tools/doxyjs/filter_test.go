package main

import (
	"encoding/xml"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

/**
 * sampleFiles are the modules under testdata/sample.
 */
var sampleFiles = []string{"model/rule.js", "ui/panel.js"}

/**
 * filterSample filters a sample module with namespaces relative to the
 * sample directory.
 *
 * @param t The test.
 * @param rel The module's path under testdata/sample.
 * @return The converted text.
 */
func filterSample(t *testing.T, rel string) string {
	t.Helper()
	t.Setenv("DOXYJS_ROOT", filepath.Join("testdata", "sample"))
	out, err := Filter(filepath.Join("testdata", "sample", rel))
	if err != nil {
		t.Fatal(err)
	}
	return out
}

/**
 * TestFilterGolden compares the converted samples with the checked-in
 * expected output.
 *
 * @param t The test.
 */
func TestFilterGolden(t *testing.T) {
	for _, rel := range sampleFiles {
		want, err := os.ReadFile(filepath.Join("testdata", "sample", rel+".expected"))
		if err != nil {
			t.Fatal(err)
		}
		if got := filterSample(t, rel); got != string(want) {
			t.Errorf("%s differs from %s.expected\n got:\n%s", rel, rel, got)
		}
	}
}

/**
 * TestFilterKeepsLines checks that the output has exactly as many lines as
 * the source, which keeps Doxygen's line numbers and links honest.
 *
 * @param t The test.
 */
func TestFilterKeepsLines(t *testing.T) {
	for _, rel := range sampleFiles {
		src, err := os.ReadFile(filepath.Join("testdata", "sample", rel))
		if err != nil {
			t.Fatal(err)
		}
		if got, want := strings.Count(filterSample(t, rel), "\n"), strings.Count(string(src), "\n"); got != want {
			t.Errorf("%s: %d lines out, %d lines in", rel, got, want)
		}
	}
}

/**
 * TestCppType checks the JSDoc to C++ type conversion.
 *
 * @param t The test.
 */
func TestCppType(t *testing.T) {
	cases := map[string]string{
		"":                            "any",
		"*":                           "any",
		"string":                      "string",
		"?number":                     "number",
		"number=":                     "number",
		"...string":                   "string",
		"string[]":                    "Array<string>",
		"Array<Rule>":                 "Array<Rule>",
		"Array.<Rule>":                "Array<Rule>",
		"string|number":               "Union<string, number>",
		"Map<string, Set<string>>":    "Map<string, Set<string>>",
		"Object<string, Entity>|null": "Union<Object<string, Entity>, null>",
		"(string|number)[]":           "Array<Union<string, number>>",
		"function(string): number":    "Function",
		"{a: number}":                 "object",
		"'a'|'b'":                     "Union<string, string>",
		"module:model/Rule":           "model::Rule",
		"Foo.Bar":                     "Foo::Bar",
		"Promise<void>":               "Promise<void>",
	}
	for in, want := range cases {
		if got := CppType(in); got != want {
			t.Errorf("CppType(%q) = %q, want %q", in, got, want)
		}
	}
}

/**
 * TestCleanDoc checks that JSDoc types are removed from tags and the line
 * count is kept.
 *
 * @param t The test.
 */
func TestCleanDoc(t *testing.T) {
	in := "/**\n * Hi.\n * @param {Map<string, {a: number}>} nodes The nodes.\n * @param {?number} [weight=1] Weight.\n * @returns {Promise<void>} Done.\n * @type {string}\n */"
	want := "/**\n * Hi.\n * @param nodes The nodes.\n * @param weight Weight.\n * @return Done.\n *\n */"
	got := CleanDoc(in)
	if got != want {
		t.Errorf("CleanDoc:\n got %q\nwant %q", got, want)
	}
	if strings.Count(got, "\n") != strings.Count(in, "\n") {
		t.Error("CleanDoc changed the number of lines")
	}
}

/**
 * TestParseTags checks the types read from a doc comment.
 *
 * @param t The test.
 */
func TestParseTags(t *testing.T) {
	tags := ParseTags("/**\n * @param {string[]} ids Ids.\n * @param {?number} [n=2] N.\n * @return {boolean} Yes.\n * @type {Foo}\n */")
	if tags.Params["ids"] != "string[]" || tags.Params["n"] != "?number" || tags.Return != "boolean" || !tags.HasReturn || tags.Type != "Foo" {
		t.Errorf("ParseTags = %+v", tags)
	}
}

/**
 * TestSourceModules checks that module syntax is blanked without moving
 * anything, and that imports are recorded.
 *
 * @param t The test.
 */
func TestSourceModules(t *testing.T) {
	text := "import { a } from './a.js';\nimport b, {\n  c,\n} from \"b\";\nimport './side.js';\nexport * from './re.js';\nexport { a };\nexport default class K {}\nconst m = import('./x.js');\n"
	s := NewSource("t.js", []byte(text))
	if len(s.Prepared) != len(text) || strings.Count(s.Prepared, "\n") != strings.Count(text, "\n") {
		t.Fatal("preparing the source moved something")
	}
	var specs []string
	for _, i := range s.Imports {
		specs = append(specs, i.Spec)
	}
	if got := strings.Join(specs, ","); got != "./a.js,b,./side.js,./re.js" {
		t.Errorf("imports = %s", got)
	}
	if s.Imports[1].Line != 2 {
		t.Errorf("multi-line import starts on line %d, want 2", s.Imports[1].Line)
	}
	if strings.Contains(s.Prepared, "export") || strings.Contains(s.Prepared, "import") {
		t.Errorf("module syntax left in:\n%s", s.Prepared)
	}
}

/**
 * TestDocBeforeSkipsModifiers checks that a doc comment is found across
 * the words that precede a member's name.
 *
 * @param t The test.
 */
func TestDocBeforeSkipsModifiers(t *testing.T) {
	text := "class A {\n  /** Doc. */\n  static async get x() {}\n}\n"
	s := NewSource("t.js", []byte(text))
	if _, ok := s.DocBefore(strings.Index(text, "x()")); !ok {
		t.Error("the doc comment was not found across static async get")
	}
	if _, ok := s.DocBefore(strings.Index(text, "class")); ok {
		t.Error("found a doc comment where there is none")
	}
}

/**
 * TestNamespaceFor checks how directories become namespaces.
 *
 * @param t The test.
 */
func TestNamespaceFor(t *testing.T) {
	cases := []struct{ path, root, want string }{
		{"src/model/rule.js", "src", "model"},
		{"src/ui/panels/list.js", "src", "ui::panels"},
		{"src/main.js", "src", ""},
		{"other/x.js", "src", ""},
		{"src/3d-view/x.js", "src", "_3d_view"},
	}
	for _, c := range cases {
		if got := namespaceFor(c.path, c.root); got != c.want {
			t.Errorf("namespaceFor(%q, %q) = %q, want %q", c.path, c.root, got, c.want)
		}
	}
}

/**
 * TestNoFreeLine checks that a module with no blank line to open a namespace
 * on is converted without one, not broken.
 *
 * @param t The test.
 */
func TestNoFreeLine(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "m"), 0o755); err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(dir, "m", "a.js")
	if err := os.WriteFile(p, []byte("/** A. */\nclass A {}\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv("DOXYJS_ROOT", dir)
	out, err := Filter(p)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(out, "namespace") || !strings.Contains(out, "class A {") {
		t.Errorf("unexpected output:\n%s", out)
	}
}

/**
 * TestSyntaxError checks that a file that does not parse is an error naming
 * the file.
 *
 * @param t The test.
 */
func TestSyntaxError(t *testing.T) {
	p := filepath.Join(t.TempDir(), "bad.js")
	if err := os.WriteFile(p, []byte("class {"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := Filter(p); err == nil || !strings.Contains(err.Error(), "bad.js") {
		t.Errorf("err = %v", err)
	}
}

/**
 * xmlMember is a member in Doxygen's XML output.
 */
type xmlMember struct {
	/** Kind is function, variable and so on. */
	Kind string `xml:"kind,attr"`
	/** Prot is the access level. */
	Prot string `xml:"prot,attr"`
	/** Static is yes or no. */
	Static string `xml:"static,attr"`
	/** Name is the member's name. */
	Name string `xml:"name"`
	/** Brief is the member's brief description. */
	Brief string `xml:"briefdescription>para"`
	/** Params are the parameters. */
	Params []struct {
		/** Name is the parameter's name. */
		Name string `xml:"declname"`
	} `xml:"param"`
}

/**
 * xmlCompound is a class or namespace in Doxygen's XML output.
 */
type xmlCompound struct {
	/** Name is the compound's qualified name. */
	Name string `xml:"compoundname"`
	/** Bases are the base classes. */
	Bases []string `xml:"basecompoundref"`
	/** Members are the members. */
	Members []xmlMember `xml:"sectiondef>memberdef"`
}

/**
 * TestDoxygen runs Doxygen over the samples through the filter and checks
 * the result: no warnings, with the namespaces, base classes, private
 * members, parameter names and descriptions Doxygen loses on raw JavaScript.
 *
 * @param t The test.
 */
func TestDoxygen(t *testing.T) {
	if _, err := exec.LookPath("doxygen"); err != nil {
		t.Skip("doxygen is not installed")
	}
	tmp := t.TempDir()
	bin := filepath.Join(tmp, "doxyjs")
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatalf("build: %v\n%s", err, out)
	}
	sample, _ := filepath.Abs(filepath.Join("testdata", "sample"))
	conf := "INPUT=" + sample + "\nRECURSIVE=YES\nFILE_PATTERNS=*.js\nEXTENSION_MAPPING=js=C++\nFILTER_PATTERNS=*.js=" + bin +
		"\nEXTRACT_PRIVATE=YES\nEXTRACT_STATIC=YES\nJAVADOC_AUTOBRIEF=YES\nWARN_IF_UNDOCUMENTED=YES\nWARN_NO_PARAMDOC=YES\n" +
		"GENERATE_HTML=NO\nGENERATE_LATEX=NO\nGENERATE_XML=YES\nQUIET=YES\nOUTPUT_DIRECTORY=" + tmp + "/out\n"
	if err := os.WriteFile(filepath.Join(tmp, "Doxyfile"), []byte(conf), 0o644); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("doxygen", "Doxyfile")
	cmd.Dir = tmp
	cmd.Env = append(os.Environ(), "DOXYJS_ROOT="+sample)
	if out, err := cmd.CombinedOutput(); err != nil || len(strings.TrimSpace(string(out))) > 0 {
		t.Fatalf("doxygen: %v\n%s", err, out)
	}
	read := func(name string) xmlCompound {
		data, err := os.ReadFile(filepath.Join(tmp, "out", "xml", name))
		if err != nil {
			t.Fatal(err)
		}
		var doc struct {
			/** Compound is the compound definition. */
			Compound xmlCompound `xml:"compounddef"`
		}
		if err := xml.Unmarshal(data, &doc); err != nil {
			t.Fatal(err)
		}
		return doc.Compound
	}
	rule := read("classmodel_1_1Rule.xml")
	if len(rule.Bases) != 1 || rule.Bases[0] != "EventTarget" {
		t.Errorf("Rule bases = %v", rule.Bases)
	}
	by := map[string]xmlMember{}
	for _, m := range rule.Members {
		by[m.Name+"/"+m.Kind] = m
	}
	for _, c := range []struct{ key, prot, brief string }{
		{"_name/variable", "private", "The rule's name."},
		{"_matches/function", "private", "Does it match?"},
		{"count/variable", "public", "How many rules were created."},
		{"create/function", "public", "Make a default rule."},
	} {
		m, ok := by[c.key]
		if !ok || m.Prot != c.prot || strings.TrimSpace(m.Brief) != c.brief {
			t.Errorf("%s = %+v, want %s %q", c.key, m, c.prot, c.brief)
		}
	}
	if ctor := by["Rule/function"]; len(ctor.Params) != 3 || ctor.Params[0].Name != "name" {
		t.Errorf("constructor params = %+v", ctor.Params)
	}
	read("classui_1_1Panel.xml")
}
