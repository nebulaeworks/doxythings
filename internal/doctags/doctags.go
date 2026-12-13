/**
 * Package doctags links a graph's entities to their Doxygen pages using
 * Doxygen's tag file (GENERATE_TAGFILE), which records the HTML file and
 * anchor of every documented compound and member.
 */
package doctags

import (
	"encoding/xml"
	"io"
	"strings"

	"github.com/nebulaeworks/doxythings/internal/graph"
)

/**
 * tagFile is the part of a Doxygen tag file the index reads.
 */
type tagFile struct {
	/** Compounds are the documented classes, namespaces, files and so on. */
	Compounds []tagCompound `xml:"compound"`
}

/**
 * tagCompound is one compound element of the tag file.
 */
type tagCompound struct {
	/** Kind is class, struct, namespace, file and so on. */
	Kind string `xml:"kind,attr"`
	/** Name is the qualified name. */
	Name string `xml:"name"`
	/** Filename is the compound's page. */
	Filename string `xml:"filename"`
	/** Members are the functions, variables and other members it documents. */
	Members []tagMember `xml:"member"`
}

/**
 * tagMember is one member element of a compound.
 */
type tagMember struct {
	/** Kind is function, variable, typedef, enumeration and so on. */
	Kind string `xml:"kind,attr"`
	/** Name is the unqualified name. */
	Name string `xml:"name"`
	/** AnchorFile is the page the member is on. */
	AnchorFile string `xml:"anchorfile"`
	/** Anchor is the member's anchor on that page. */
	Anchor string `xml:"anchor"`
	/** ArgList is the parameter list as Doxygen prints it, for functions. */
	ArgList string `xml:"arglist"`
}

/**
 * member is a documented member, ready to be matched.
 */
type member struct {
	/** href is the page and anchor, relative to the Doxygen output. */
	href string
	/** params is the number of parameters, or -1 when the member is not a function. */
	params int
}

/**
 * Index finds the Doxygen page of an entity by qualified name.
 */
type Index struct {
	/** pages maps a compound's qualified name to its page. */
	pages map[string]string
	/** members maps a compound's qualified name, then a member name, to the members with it. */
	members map[string]map[string][]member
}

/**
 * Read parses a Doxygen tag file.
 *
 * @param r The tag file.
 * @return The index, or the parse error.
 */
func Read(r io.Reader) (*Index, error) {
	var tf tagFile
	if err := xml.NewDecoder(r).Decode(&tf); err != nil {
		return nil, err
	}
	ix := &Index{pages: map[string]string{}, members: map[string]map[string][]member{}}
	for _, c := range tf.Compounds {
		if c.Kind == "file" || c.Kind == "dir" || c.Kind == "page" || c.Kind == "group" {
			continue
		}
		ix.pages[c.Name] = c.Filename
		for _, m := range c.Members {
			switch m.Kind {
			case "function", "variable", "typedef", "enumeration", "enumvalue":
			default:
				continue
			}
			if ix.members[c.Name] == nil {
				ix.members[c.Name] = map[string][]member{}
			}
			params := -1
			if m.Kind == "function" {
				params = paramCount(m.ArgList)
			}
			ix.members[c.Name][m.Name] = append(ix.members[c.Name][m.Name],
				member{href: m.AnchorFile + "#" + m.Anchor, params: params})
		}
	}
	return ix, nil
}

/**
 * paramCount counts the parameters in a parameter list such as
 * "(std::map<int, int> m, int n) const", ignoring commas nested in angle
 * brackets or parentheses.
 *
 * @param args The parameter list, with its parentheses.
 * @return The number of parameters.
 */
func paramCount(args string) int {
	start := strings.IndexByte(args, '(')
	if start < 0 {
		return 0
	}
	if strings.HasPrefix(strings.ReplaceAll(args[start:], " ", ""), "(void)") {
		return 0
	}
	depth, count, any := 0, 1, false
	for _, r := range args[start+1:] {
		switch r {
		case '(', '<', '[', '{':
			depth++
			any = true
		case ')', '>', ']', '}':
			if depth == 0 && r == ')' {
				if !any {
					return 0
				}
				return count
			}
			depth--
		case ',':
			if depth == 0 {
				count++
			}
			any = true
		case ' ', '\t':
		default:
			any = true
		}
	}
	return count
}

/**
 * sigParams counts the parameters in a clang function type such as
 * "double (int, int) const", which is what an entity's Sig holds.
 *
 * @param sig The function type.
 * @return The number of parameters, or -1 when sig is not a function type.
 */
func sigParams(sig string) int {
	if !strings.Contains(sig, "(") {
		return -1
	}
	return paramCount(sig)
}

/**
 * Attach sets the documentation link of every entity the tag file knows,
 * leaving entities that already have a link alone. Overloaded functions are
 * told apart by their parameter count when the graph records it.
 *
 * @param g The graph to update.
 * @return How many entities were linked.
 */
func (ix *Index) Attach(g *graph.Graph) int {
	byID := make(map[string]*graph.Entity, len(g.Entities))
	for i := range g.Entities {
		byID[g.Entities[i].ID] = &g.Entities[i]
	}
	linked := 0
	for i := range g.Entities {
		e := &g.Entities[i]
		if e.Doc != nil && e.Doc.Href != "" {
			continue
		}
		href := ix.find(e, byID)
		if href == "" {
			continue
		}
		if e.Doc == nil {
			e.Doc = &graph.Doc{}
		}
		e.Doc.Href = href
		linked++
	}
	return linked
}

/**
 * find looks up an entity's page.
 *
 * @param e The entity.
 * @param byID All entities, by id, to find its parent.
 * @return The href, or "" when the tag file does not document it.
 */
func (ix *Index) find(e *graph.Entity, byID map[string]*graph.Entity) string {
	if page, ok := ix.pages[e.QName]; ok && e.Kind != "constructor" && e.Kind != "destructor" {
		return page
	}
	parent, ok := byID[e.Parent]
	if !ok {
		return ""
	}
	candidates := ix.members[parent.QName][e.Name]
	if len(candidates) == 0 {
		return ""
	}
	if want := sigParams(e.Sig); want >= 0 {
		for _, m := range candidates {
			if m.params == want {
				return m.href
			}
		}
	}
	return candidates[0].href
}
