package main

import "strings"

/**
 * LineBuffer is the output under construction: exactly one string per source
 * line, so every declaration stays on the line it occupies in the JavaScript
 * and Doxygen's line numbers and source links point at the real code.
 */
type LineBuffer struct {
	/** lines holds the text of each line; index 0 is line 1. */
	lines []string
}

/**
 * NewLineBuffer returns a buffer of n empty lines.
 *
 * @param n The number of lines.
 * @return The buffer.
 */
func NewLineBuffer(n int) *LineBuffer {
	return &LineBuffer{lines: make([]string, n)}
}

/**
 * Set replaces a line's text.
 *
 * @param line The 1-based line.
 * @param text The new text.
 */
func (b *LineBuffer) Set(line int, text string) {
	if line >= 1 && line <= len(b.lines) {
		b.lines[line-1] = text
	}
}

/**
 * Append adds text to a line, after a space when the line is not empty.
 *
 * @param line The 1-based line.
 * @param text The text to add.
 */
func (b *LineBuffer) Append(line int, text string) {
	if line < 1 || line > len(b.lines) {
		return
	}
	if b.lines[line-1] != "" {
		text = " " + text
	}
	b.lines[line-1] += text
}

/**
 * Empty reports whether a line has no text.
 *
 * @param line The 1-based line.
 * @return True if nothing has been written to it.
 */
func (b *LineBuffer) Empty(line int) bool {
	return line >= 1 && line <= len(b.lines) && b.lines[line-1] == ""
}

/**
 * LastUsed returns the last line that has text.
 *
 * @return The 1-based line, or 0 when the buffer is empty.
 */
func (b *LineBuffer) LastUsed() int {
	for i := len(b.lines) - 1; i >= 0; i-- {
		if b.lines[i] != "" {
			return i + 1
		}
	}
	return 0
}

/**
 * String returns the buffer as text, one line per source line.
 *
 * @return The text.
 */
func (b *LineBuffer) String() string {
	return strings.Join(b.lines, "\n")
}
