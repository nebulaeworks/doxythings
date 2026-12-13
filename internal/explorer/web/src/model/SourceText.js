/**
 * The text of a source file, as the code view and the flowchart read it:
 * by line, and by the byte offsets the graph locates flow steps with. The
 * graph counts bytes of UTF-8 from the start of the line a function's
 * definition begins on, so a file with characters beyond ASCII is converted
 * here rather than counted in JavaScript's own units.
 */
export class SourceText {
  /** The file's lines, without their line ends. @type {string[]} */
  lines;

  /** The file's UTF-8 bytes, made the first time an offset is read. @type {?Uint8Array} */
  #bytes = null;

  /** The byte offset each line starts at, made with the bytes. @type {?number[]} */
  #starts = null;

  /** The file's text. @type {string} */
  #text;

  /**
   * Wrap a file's text.
   *
   * @param {string} text The text.
   */
  constructor(text) {
    this.#text = text;
    this.lines = text.split(/\r?\n/);
  }

  /**
   * Some of the file's lines.
   *
   * @param {number} from The first, counted from 1.
   * @param {number} to The last; lines past the end of the file are left out.
   * @return {Array<{number: number, text: string}>} The lines with their numbers.
   */
  range(from, to) {
    const out = [];
    for (let n = Math.max(1, from); n <= Math.min(to, this.lines.length); n++) out.push({ number: n, text: this.lines[n - 1] });
    return out;
  }

  /**
   * The text of a span, given as byte offsets from the start of a line.
   *
   * @param {number} line The line the offsets count from, from 1.
   * @param {number[]} span The [from, to) offsets.
   * @return {string} The text, or "" when the span is outside the file.
   */
  slice(line, span) {
    const at = this.#lineStart(line);
    if (at === null || !span || span.length !== 2) return '';
    const bytes = this.#bytes;
    const from = Math.min(bytes.length, at + span[0]);
    const to = Math.min(bytes.length, at + span[1]);
    return new TextDecoder().decode(bytes.subarray(from, to));
  }

  /**
   * The lines a span covers, leaving out space at its end.
   *
   * @param {number} line The line the offsets count from, from 1.
   * @param {number[]} span The [from, to) offsets.
   * @return {?number[]} The first and last line, or null when the span is
   * outside the file.
   */
  linesOf(line, span) {
    const at = this.#lineStart(line);
    if (at === null || !span || span.length !== 2) return null;
    const lineAt = (offset) => {
      const starts = this.#starts;
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= offset) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };
    // A head such as "if (x) " runs on to the statement after it; its own
    // text ends at the last character that is not space.
    const bytes = this.#bytes;
    let end = Math.min(bytes.length, at + span[1]) - 1;
    while (end > at + span[0] && (bytes[end] === 32 || bytes[end] === 9 || bytes[end] === 10 || bytes[end] === 13)) end--;
    return [lineAt(at + span[0]), lineAt(end)];
  }

  /**
   * The byte offset a line starts at, reading the bytes the first time.
   *
   * @param {number} line The line, from 1.
   * @return {?number} The offset, or null past the end of the file.
   */
  #lineStart(line) {
    if (this.#bytes === null) {
      this.#bytes = new TextEncoder().encode(this.#text);
      this.#starts = [0];
      for (let i = 0; i < this.#bytes.length; i++) if (this.#bytes[i] === 10) this.#starts.push(i + 1);
    }
    return line >= 1 && line <= this.#starts.length ? this.#starts[line - 1] : null;
  }
}
