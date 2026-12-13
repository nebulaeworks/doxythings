/**
 * Package clangast builds an explorer graph from clang's JSON AST dump
 * (clang -Xclang -ast-dump=json), which gives resolved calls, real types,
 * virtual functions and field reads and writes. It reads compile_commands.json
 * to run clang over every translation unit and merges the results.
 */
package clangast

import (
	"encoding/json"
	"io"
	"strings"
)

/**
 * Pos is a resolved source position.
 */
type Pos struct {
	/** File is the path as clang reported it. */
	File string
	/** Line is the 1-based line. */
	Line int
	/** Col is the 1-based column, in bytes. */
	Col int
	/** Offset is the byte offset from the start of the file. */
	Offset int
	/** TokLen is the length of the token there, in bytes. */
	TokLen int
	/** Macro marks a position inside a macro expansion, at the macro's use. */
	Macro bool
}

/**
 * TypeInfo is a type as clang prints it.
 */
type TypeInfo struct {
	/** QualType is the type as written, with qualifiers. */
	QualType string `json:"qualType"`
	/** DesugaredQualType is the type with aliases resolved, when it differs. */
	DesugaredQualType string `json:"desugaredQualType"`
}

/**
 * Text returns the most informative spelling: the desugared type when
 * there is one (it is fully qualified), else the type as written.
 *
 * @return The type's text, or "" for a nil receiver.
 */
func (t *TypeInfo) Text() string {
	if t == nil {
		return ""
	}
	if t.DesugaredQualType != "" {
		return t.DesugaredQualType
	}
	return t.QualType
}

/**
 * Base is one base class of a record.
 */
type Base struct {
	/** Type is the base class's type. */
	Type *TypeInfo `json:"type"`
	/** Access is public, protected or private. */
	Access string `json:"access"`
	/** IsVirtual says whether the inheritance is virtual. */
	IsVirtual bool `json:"isVirtual"`
}

/**
 * rawLoc is a location as clang writes it. Clang omits the file and line
 * when they are unchanged from the previous location it wrote.
 */
type rawLoc struct {
	/** File is present only when it changed. */
	File string `json:"file"`
	/** Line is present only when it changed. */
	Line int `json:"line"`
	/** Col is the column. */
	Col int `json:"col"`
	/** Offset is the byte offset from the start of the file. */
	Offset int `json:"offset"`
	/** TokLen is the length of the token there. */
	TokLen int `json:"tokLen"`
	/** SpellingLoc is where a macro's text is written. */
	SpellingLoc *rawLoc `json:"spellingLoc"`
	/** ExpansionLoc is where a macro is used. */
	ExpansionLoc *rawLoc `json:"expansionLoc"`
}

/**
 * rawRange is a node's source range.
 */
type rawRange struct {
	/** Begin is the first location. */
	Begin rawLoc `json:"begin"`
	/** End is the last location. */
	End rawLoc `json:"end"`
}

/**
 * Node is one node of clang's JSON AST. Only the fields the adapter uses
 * are decoded.
 */
type Node struct {
	/** ID is clang's id for the node; unique only within one clang run. */
	ID string `json:"id"`
	/** Kind is the node kind, e.g. "CXXMethodDecl". */
	Kind string `json:"kind"`
	/** Name is the declared or referenced name. */
	Name string `json:"name"`
	/** MangledName is the linker symbol of a function or variable. */
	MangledName string `json:"mangledName"`
	/** Type is the node's type. */
	Type *TypeInfo `json:"type"`
	/** IsImplicit marks compiler-generated declarations. */
	IsImplicit bool `json:"isImplicit"`
	/** CompleteDefinition marks a record that has its body. */
	CompleteDefinition bool `json:"completeDefinition"`
	/** TagUsed is class, struct, union or enum. */
	TagUsed string `json:"tagUsed"`
	/** StorageClass is static, extern and so on. */
	StorageClass string `json:"storageClass"`
	/** Virtual marks a virtual method. */
	Virtual bool `json:"virtual"`
	/** Pure marks a pure virtual method. */
	Pure bool `json:"pure"`
	/** HasElse marks an if statement with an else branch. */
	HasElse bool `json:"hasElse"`
	/** Constexpr marks a constexpr function. */
	Constexpr bool `json:"constexpr"`
	/** PreviousDecl is the id of the earlier declaration of the same entity. */
	PreviousDecl string `json:"previousDecl"`
	/** ParentDeclContextID is the id of the semantic parent of an out-of-line definition. */
	ParentDeclContextID string `json:"parentDeclContextId"`
	/** Bases are a record's base classes. */
	Bases []Base `json:"bases"`
	/** Access is the access of an access specifier declaration. */
	Access string `json:"access"`
	/** OpCode is an operator expression's operator. */
	OpCode string `json:"opcode"`
	/** IsArrow marks a member access through ->. */
	IsArrow bool `json:"isArrow"`
	/** CastKind is a cast expression's kind, such as NoOp or LValueToRValue. */
	CastKind string `json:"castKind"`
	/** ReferencedDecl is what a DeclRefExpr names. */
	ReferencedDecl *Node `json:"referencedDecl"`
	/** ReferencedMemberDecl is the id of what a MemberExpr names. */
	ReferencedMemberDecl string `json:"referencedMemberDecl"`
	/** AnyInit is the member a constructor initializer sets. */
	AnyInit *Node `json:"anyInit"`
	/** BaseInit is set when a constructor initializer constructs a base class. */
	BaseInit *TypeInfo `json:"baseInit"`
	/** Inner holds the node's children in source order. */
	Inner []*Node `json:"inner"`

	/** Text is the text of a documentation comment's text or verbatim line. */
	Text string `json:"text"`
	/** Param is the parameter a documentation comment's @param or @tparam names. */
	Param string `json:"param"`
	/** Direction is "in", "out" or "in,out" on a documented parameter. */
	Direction string `json:"direction"`
	/** Explicit marks a parameter direction written in the comment. */
	Explicit bool `json:"explicit"`
	/** Args are the words a documentation command takes, such as an exception type. */
	Args []string `json:"args"`
	/** RenderKind says how an inline documentation command shows its words. */
	RenderKind string `json:"renderKind"`

	/** Loc is the node's location. */
	Loc *rawLoc `json:"loc"`
	/** Range is the node's source range. */
	Range *rawRange `json:"range"`

	/** Pos is Loc resolved to an absolute position. */
	Pos Pos `json:"-"`
	/** Begin is the start of the range, resolved. */
	Begin Pos `json:"-"`
	/** End is the end of the range, resolved. */
	End Pos `json:"-"`
}

/**
 * locState tracks the file and line clang last wrote, to undo its
 * delta encoding.
 */
type locState struct {
	/** file is the last file seen. */
	file string
	/** line is the last line seen. */
	line int
}

/**
 * resolve turns a location as written into an absolute one and advances the
 * state exactly as clang's writer did: spelling location first, then the
 * expansion location.
 *
 * @param r The location, possibly nil.
 * @return The resolved position, using the expansion location of a macro.
 */
func (s *locState) resolve(r *rawLoc) Pos {
	if r == nil {
		return Pos{}
	}
	if r.SpellingLoc != nil || r.ExpansionLoc != nil {
		s.resolve(r.SpellingLoc)
		p := s.resolve(r.ExpansionLoc)
		p.Macro = true
		return p
	}
	if r.File != "" {
		s.file = r.File
	}
	if r.Line != 0 {
		s.line = r.Line
	}
	return Pos{File: s.file, Line: s.line, Col: r.Col, Offset: r.Offset, TokLen: r.TokLen}
}

/**
 * annotate resolves the locations of n and its descendants in document
 * order, which is the order clang wrote them in.
 *
 * @param n The node to annotate.
 * @param s The running location state.
 */
func annotate(n *Node, s *locState) {
	n.Pos = s.resolve(n.Loc)
	if n.Range != nil {
		n.Begin = s.resolve(&n.Range.Begin)
		n.End = s.resolve(&n.Range.End)
	}
	if n.Loc == nil {
		n.Pos = n.Begin // expressions have a range but no loc
	}
	for _, c := range n.Inner {
		if c != nil {
			annotate(c, s)
		}
	}
}

/**
 * Decode reads the concatenated JSON documents that -ast-dump-filter
 * produces, one per matched declaration, and passes each, annotated with
 * absolute positions, to fn.
 *
 * @param r The clang output.
 * @param fn Called with every document; a non-nil error stops decoding.
 * @return The first error from fn or from malformed JSON, or nil.
 */
func Decode(r io.Reader, fn func(*Node) error) error {
	dec := json.NewDecoder(r)
	for {
		var n Node
		if err := dec.Decode(&n); err != nil {
			if err == io.EOF {
				return nil
			}
			return err
		}
		annotate(&n, &locState{})
		if err := fn(&n); err != nil {
			return err
		}
	}
}

/**
 * isFunction reports whether a node kind declares a function-like entity.
 *
 * @param kind The node kind.
 * @return True for functions, methods, constructors, destructors and
 * conversion operators.
 */
func isFunction(kind string) bool {
	switch kind {
	case "FunctionDecl", "CXXMethodDecl", "CXXConstructorDecl",
		"CXXDestructorDecl", "CXXConversionDecl", "CXXDeductionGuideDecl":
		return true
	}
	return false
}

/**
 * hasSuffixConst reports whether a function type, such as "double () const",
 * is const-qualified.
 *
 * @param qualType The function's type text.
 * @return True if the method is const.
 */
func hasSuffixConst(qualType string) bool {
	i := strings.LastIndex(qualType, ")")
	return i >= 0 && strings.Contains(qualType[i:], "const")
}
