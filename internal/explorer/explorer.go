/**
 * Package explorer writes the code explorer: a static site, in plain
 * JavaScript, HTML and CSS, that draws a graph file as an interactive,
 * explorable picture of a codebase. The site works from file:// and on any
 * static host such as GitHub Pages or GitLab Pages.
 */
package explorer

import "embed"

/**
 * webFiles holds the viewer: its modules, the vendored libraries, the page
 * and the stylesheet.
 */
//go:embed web/src web/vendor web/index.html web/style.css
var webFiles embed.FS
