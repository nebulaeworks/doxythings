/**
 * Splits C and C++ source lines into coloured pieces: keywords, types,
 * strings, numbers, comments and preprocessor lines. It reads line by line,
 * carrying a block comment or raw string over from one line to the next,
 * and is meant to make code readable, not to parse it.
 */
export class CodeHighlighter {
  /** The words that are keywords. @type {Set<string>} */
  static KEYWORDS = new Set(
    (
      'alignas alignof and asm auto break case catch class co_await co_return co_yield concept const ' +
      'consteval constexpr constinit const_cast continue decltype default delete do dynamic_cast else ' +
      'enum explicit export extern false final for friend goto if inline mutable namespace new noexcept ' +
      'not nullptr operator or override private protected public register reinterpret_cast requires ' +
      'return sizeof static static_assert static_cast struct switch template this thread_local throw ' +
      'true try typedef typeid typename union using virtual volatile while'
    ).split(' '),
  );

  /** The words that are built-in types. @type {Set<string>} */
  static TYPES = new Set(
    (
      'bool char char8_t char16_t char32_t double float int long short signed unsigned void wchar_t ' +
      'size_t ptrdiff_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t'
    ).split(' '),
  );

  /** What carries over from the previous line: null, "comment" or a raw string's end. @type {?string} */
  #open = null;

  /**
   * Split one line into pieces. Lines must be given in order.
   *
   * @param {string} line The line.
   * @return {Array<{text: string, kind: string}>} The pieces, whose kinds
   * are "", "keyword", "type", "string", "number", "comment" or
   * "preprocessor".
   */
  line(line) {
    const out = [];
    const push = (text, kind) => {
      if (text === '') return;
      const last = out[out.length - 1];
      if (last && last.kind === kind) last.text += text;
      else out.push({ text, kind });
    };
    let i = 0;
    if (this.#open !== null) {
      const end = this.#open === 'comment' ? '*/' : this.#open;
      const at = line.indexOf(end);
      const kind = this.#open === 'comment' ? 'comment' : 'string';
      if (at < 0) {
        push(line, kind);
        return out;
      }
      push(line.slice(0, at + end.length), kind);
      i = at + end.length;
      this.#open = null;
    }
    if (i === 0 && /^\s*#/.test(line)) {
      const comment = line.indexOf('//');
      push(comment < 0 ? line : line.slice(0, comment), 'preprocessor');
      if (comment >= 0) push(line.slice(comment), 'comment');
      return out;
    }
    while (i < line.length) {
      const rest = line.slice(i);
      let m;
      if (rest.startsWith('//')) {
        push(rest, 'comment');
        break;
      }
      if (rest.startsWith('/*')) {
        const end = line.indexOf('*/', i + 2);
        if (end < 0) {
          push(rest, 'comment');
          this.#open = 'comment';
          break;
        }
        push(line.slice(i, end + 2), 'comment');
        i = end + 2;
      } else if ((m = /^(?:u8|[uUL])?R"([^(\s]*)\(/.exec(rest))) {
        const close = `)${m[1]}"`;
        const end = line.indexOf(close, i + m[0].length);
        if (end < 0) {
          push(rest, 'string');
          this.#open = close;
          break;
        }
        push(line.slice(i, end + close.length), 'string');
        i = end + close.length;
      } else if ((m = /^(?:u8|[uUL])?(["'])(?:\\.|(?!\1).)*\1?/.exec(rest))) {
        push(m[0], 'string');
        i += m[0].length;
      } else if ((m = /^(?:0[xX][\da-fA-F']+|0[bB][01']+|(?:\d[\d']*\.?[\d']*|\.\d[\d']*)(?:[eE][+-]?\d+)?)[uUlLfF]*/.exec(rest))) {
        push(m[0], 'number');
        i += m[0].length;
      } else if ((m = /^[A-Za-z_]\w*/.exec(rest))) {
        const w = m[0];
        push(w, CodeHighlighter.KEYWORDS.has(w) ? 'keyword' : CodeHighlighter.TYPES.has(w) ? 'type' : '');
        i += w.length;
      } else {
        push(line[i], '');
        i += 1;
      }
    }
    return out;
  }
}
