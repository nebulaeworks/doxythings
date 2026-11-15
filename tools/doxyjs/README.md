# doxyjs

A Doxygen input filter for modern JavaScript.

Doxygen's own JavaScript support loses the descriptions, parameter names and
private members of ES classes. doxyjs is an `INPUT_FILTER` that rewrites each
JavaScript file into C++-shaped declarations Doxygen understands, so
JavaScript gets the same documentation as a C++ project: namespaces, class
pages, member lists, inheritance diagrams, and include and directory graphs.

## Using it

In your Doxyfile:

```
EXTENSION_MAPPING = js=C++
FILE_PATTERNS     = *.js *.md
FILTER_PATTERNS   = *.js=/path/to/doxyjs
JAVADOC_AUTOBRIEF = YES
EXTRACT_PRIVATE   = YES
```

Set `DOXYJS_ROOT` to the directory namespaces are relative to (default: the
directory Doxygen runs in). A module in `ROOT/model/` is documented in the
namespace `model`, one in `ROOT/ui/panels/` in `ui::panels`.

## What it does

| JavaScript              | Documented as                                    |
|-------------------------|--------------------------------------------------|
| `class A extends B`     | `class A : public B`                             |
| `#name` members         | private members named `_name`                    |
| `static` members        | static members                                   |
| getter and setter       | two overloads of the same name                   |
| constructor             | a constructor with the class's name              |
| field holding a function | a method                                        |
| `import ... from 'x'`   | `#include "x"` (include and directory graphs)    |
| a directory             | a namespace                                      |

Doc comments are Doxygen block comments (`/** ... */`), with Doxygen commands
and Markdown as in C++. JSDoc types inside the tags move into the
declarations, so Doxygen shows typed signatures:

```js
/**
 * Look something up.
 *
 * @param {Map<string, Node>} nodes Where to look.
 * @param {?number} [depth=1] How deep.
 * @return {Promise<Node[]>} What was found.
 */
async find(nodes, depth = 1) {}
```

becomes `Promise<Array<Node>> find(Map<string, Node> nodes, number depth = 1)`
with the types removed from the comment. Types are spelled the C++ way:
`string[]` is `Array<string>`, `A|B` is `Union<A, B>`, `?T` is `T`, function
types are `Function` and object literal types are `object`. A field's type
comes from `@type {T}`. Anything without a type is `any`. `@fileoverview` is
read as `@file`.

Each declaration is written on the line it occupies in the JavaScript, so
Doxygen's line numbers and source links point at the real code. A namespace
is opened on the closest blank line above the first documented declaration;
a module with no blank line there is documented outside any namespace.

## Limits

doxyjs reads what is written, it does not run or analyse the code. It parses
ES2022 classes and modules. Top-level `await`, decorators and the `accessor`
keyword are not supported, and a file that does not parse is an error.
Private names lose their `#` (C++ has none). Nested `@param` properties such
as `options.depth` are left as written.

## Building

```sh
make build   # bin/doxyjs
make test    # go vet and go test; the Doxygen test needs doxygen
make docs    # doxyjs's own documentation, needs doxygo (DOXYGO=path)
```

## License

MPL-2.0, see `LICENSE`.
