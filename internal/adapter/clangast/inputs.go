package clangast

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * sortedUnits orders translation units by file and directory, so a build
 * merges them in the same order on every machine.
 *
 * @param cmds The units, in any order.
 * @return A sorted copy.
 */
func sortedUnits(cmds []CompileCommand) []CompileCommand {
	out := append([]CompileCommand(nil), cmds...)
	key := func(c CompileCommand) string {
		f := c.File
		if !filepath.IsAbs(f) {
			f = filepath.Join(c.Directory, f)
		}
		return filepath.Clean(f) + "\x00" + c.Directory
	}
	sort.SliceStable(out, func(i, j int) bool { return key(out[i]) < key(out[j]) })
	return out
}

/**
 * relToRoot turns a path as the compiler named it into one relative to the
 * project root, with forward slashes.
 *
 * @param root The project root; when empty the path is only cleaned.
 * @param dir The compiler's working directory, for relative paths.
 * @param f The path.
 * @return The relative path, or "" when it is outside the root.
 */
func relToRoot(root, dir, f string) string {
	if !filepath.IsAbs(f) {
		f = filepath.Join(dir, f)
	}
	f = filepath.Clean(f)
	if root == "" {
		return filepath.ToSlash(f)
	}
	rel, err := filepath.Rel(root, f)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return ""
	}
	return filepath.ToSlash(rel)
}

/**
 * fileBlob returns the git blob id of a file's current content.
 *
 * @param path The file.
 * @return The id, or "missing" when the file cannot be read.
 */
func fileBlob(path string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return "missing"
	}
	return graph.BlobID(data)
}

/**
 * Toolchain names the compiler: the first line of its --version output.
 *
 * @param clang The clang++ executable; "clang++" when empty.
 * @return The name, or "unknown" when clang cannot be run.
 */
func Toolchain(clang string) string {
	if clang == "" {
		clang = "clang++"
	}
	out, err := exec.Command(clang, "--version").Output()
	if err != nil {
		return "unknown"
	}
	line, _, _ := strings.Cut(string(out), "\n")
	return strings.TrimSpace(line)
}

/**
 * UnitDigest digests the options clang reads a unit with. The project root
 * and the build directory are replaced by placeholders first, so the same
 * build configured in different places gives the same digest.
 *
 * @param cc The unit.
 * @param cfg The adapter configuration.
 * @return The digest, as 16 hexadecimal digits.
 */
func UnitDigest(cc CompileCommand, cfg *Config) string {
	type swap struct{ from, to string }
	swaps := []swap{{filepath.Clean(cc.Directory), "$BUILD"}}
	if cfg.Root != "" {
		swaps = append(swaps, swap{filepath.Clean(cfg.Root), "$ROOT"})
	}
	sort.Slice(swaps, func(i, j int) bool { return len(swaps[i].from) > len(swaps[j].from) })
	h := sha256.New()
	for _, a := range dumpArgs(cc, cfg) {
		for _, s := range swaps {
			a = strings.ReplaceAll(a, s.from, s.to)
		}
		fmt.Fprintf(h, "%s\x00", a)
	}
	return hex.EncodeToString(h.Sum(nil))[:16]
}

/**
 * Check compares the inputs a graph was built from with the code as it is
 * now, without running clang over it: the compiler, every unit's options
 * and every file the compiler read. A new header can only matter through a
 * file that includes it, and that file's change is seen.
 *
 * @param in The graph's recorded inputs.
 * @param cmds The project's translation units now.
 * @param cfg The adapter configuration.
 * @return Why the graph is out of date, or nothing when it is current.
 */
func Check(in *graph.Inputs, cmds []CompileCommand, cfg *Config) []string {
	var why []string
	if in == nil {
		return []string{"the graph does not record its inputs; build it again"}
	}
	if tc := Toolchain(cfg.Clang); tc != in.Toolchain {
		why = append(why, fmt.Sprintf("the compiler is %q, not %q", tc, in.Toolchain))
	}
	digests := map[string][]string{}
	for _, cc := range cmds {
		f := relToRoot(cfg.Root, cc.Directory, cc.File)
		digests[f] = append(digests[f], UnitDigest(cc, cfg))
	}
	now := combineDigests(digests)
	for _, f := range sortedKeys(now) {
		switch was, ok := in.Units[f]; {
		case !ok:
			why = append(why, f+" is a new unit")
		case was != now[f]:
			why = append(why, f+" is compiled with different options")
		}
	}
	for _, f := range sortedKeys(in.Units) {
		if _, ok := now[f]; !ok {
			why = append(why, f+" is no longer compiled")
		}
	}
	for _, f := range sortedKeys(in.Files) {
		switch blob := fileBlob(filepath.Join(cfg.Root, filepath.FromSlash(f))); {
		case blob == "missing":
			why = append(why, f+" is missing")
		case blob != in.Files[f]:
			why = append(why, f+" has changed")
		}
	}
	return why
}

/**
 * combineDigests gives each unit one digest. A file compiled more than once,
 * such as by two targets, gets a digest of all its compilations, in an
 * order that does not depend on the compilation database's.
 *
 * @param digests Each unit's digests, one per compilation.
 * @return Each unit's digest.
 */
func combineDigests(digests map[string][]string) map[string]string {
	out := make(map[string]string, len(digests))
	for f, ds := range digests {
		if len(ds) == 1 {
			out[f] = ds[0]
			continue
		}
		sort.Strings(ds)
		sum := sha256.Sum256([]byte(strings.Join(ds, "\x00")))
		out[f] = hex.EncodeToString(sum[:])[:16]
	}
	return out
}

/**
 * sortedKeys returns a map's keys in order.
 *
 * @param m The map.
 * @return The keys, sorted.
 */
func sortedKeys(m map[string]string) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}
