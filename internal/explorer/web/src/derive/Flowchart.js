/**
 * Turns a function's control flow, as the graph records it, into a
 * flowchart, drawn the way a developer reads code:
 *
 * - It starts at the function's name and parameters. Each return is a way
 *   out of its own, and so is a throw nothing in the function catches; an
 *   "end" is only drawn when the function can run off its closing brace.
 * - A decision has a "yes" and a "no" way. The way that carries on is the
 *   main one, drawn straight on; a way that returns, throws or jumps leaves
 *   to the side, so a guard reads as a guard. An else-if chain is a ladder:
 *   its "no" ways are the main line, each "yes" a rung.
 * - A loop is a frame titled with its head. Its body runs down to
 *   a "next iteration" box, as continue does: nothing leads back up, the
 *   frame says it repeats. The loop is left from the frame's foot when it
 *   is done, or by a break; a loop that never ends by itself, such as
 *   while (true), has no such way. A do-while asks its question in the
 *   box at the foot.
 * - A try block sits in a frame, and its handlers hang off the frame by
 *   dashed ways: any of it may throw. Each handler is a frame titled with
 *   its catch, its steps inside. A throw inside the try block leads to the
 *   handler that catches its type.
 * - A case of a switch runs on into the next unless it ends in a break or
 *   return.
 *
 * The text of each step comes from the source, when the site has it, and
 * is never shortened: a flowchart is only useful if its steps say all they
 * do.
 */
export class Flowchart {
  /** A line longer than this has its condition broken at && and ||. @type {number} */
  static WRAP = 48;

  /** Marks a call of the function itself. @type {string} */
  static RECURSION = ' ↻';

  /** The way into the top of a loop's frame: its first step is where the frame starts, with no line to it. @type {{from: null, label: string}} */
  static #TOP = Object.freeze({ from: null, label: '' });

  /** The boxes made so far. @type {Array<{id: string, kind: string, label: string, lines: ?number[], parent: ?string}>} */
  #nodes = [];

  /** The ways made so far. @type {Array<{id: string, from: string, to: string, label: string, main: boolean, caught: boolean}>} */
  #edges = [];

  /** The source, or null when the site has none. @type {?SourceText} */
  #source;

  /** The line the definition starts on, which spans count from. @type {number} */
  #line;

  /** The function's name, to mark calls of itself. @type {string} */
  #name;

  /** The frames enclosing the steps being drawn, innermost last. @type {string[]} */
  #frames = [];

  /** The try blocks enclosing the steps being drawn, innermost last, with the throws met in each. @type {Array<Array<{id: string, type: string}>>} */
  #tries = [];

  /**
   * Start a flowchart of one function.
   *
   * @param {Entity} entity The function.
   * @param {?SourceText} source The file it is defined in, or null.
   */
  constructor(entity, source) {
    this.#source = source;
    this.#line = entity.def?.line ?? 1;
    this.#name = entity.name;
  }

  /**
   * Draw a function's flowchart.
   *
   * @param {Entity} entity The function.
   * @param {?SourceText} source The file it is defined in, or null for
   * boxes that only say what kind of step they are.
   * @return {{nodes: Array<{id: string, kind: string, label: string, lines: ?number[], parent: ?string, exits: boolean, quiet: boolean}>, edges: Array<{id: string, from: string, to: string, label: string, main: boolean}>}}
   * The boxes, each with its kind (start, end, do, if, switch,
   * return, throw, jump, next, loop-frame, try-frame or catch-frame),
   * label, source
   * lines and the frame it sits in; whether it is a way out of the
   * function; and whether it only declares or discards. Then the ways
   * between them, labelled where there is a choice, the main ones marked;
   * a way to a handler is marked caught.
   */
  static build(entity, source) {
    return new Flowchart(entity, source).#build(entity);
  }

  /**
   * Draw the whole function, from its start to its ways out.
   *
   * @param {Entity} entity The function.
   * @return {{nodes: object[], edges: object[]}} The boxes and ways.
   */
  #build(entity) {
    const names = entity.params.map((p) => p.name || p.type);
    const start = `${entity.name}(${names.join(', ')})`;
    this.#nodes.push({ id: 'start', kind: 'start', label: start, lines: entity.def ? [entity.def.line, entity.def.line] : null, parent: null, exits: false, quiet: false });
    const out = this.#seq(entity.flow, [{ from: 'start', label: '' }], null);
    if (out.length > 0) {
      this.#nodes.push({ id: 'end', kind: 'end', label: 'end', lines: null, parent: null, exits: true, quiet: false });
      this.#link(out, 'end');
    }
    return { nodes: this.#nodes, edges: this.#edges };
  }

  /**
   * Add a box, in the innermost frame.
   *
   * @param {string} kind The kind of box.
   * @param {string} label Its text.
   * @param {?object} step The step it shows, for its lines, or null.
   * @return {string} Its id.
   */
  #node(kind, label, step) {
    const id = `n${this.#nodes.length}`;
    const lines = this.#source && step?.s ? this.#source.linesOf(this.#line, step.s) : null;
    const exits = kind === 'return' || kind === 'throw';
    this.#nodes.push({ id, kind, label, lines, parent: this.#frames.at(-1) ?? null, exits, quiet: false });
    return id;
  }

  /**
   * Lead every loose end to a box.
   *
   * @param {Array<{from: string, label: string, main: ?boolean}>} ports The loose ends.
   * @param {string} to The box.
   */
  #link(ports, to) {
    for (const p of ports) {
      if (p.from === null) continue; // the top of a loop's frame
      const label = p.label ?? '';
      if (this.#edges.some((e) => e.from === p.from && e.to === to && e.label === label)) continue;
      this.#edges.push({ id: `e${this.#edges.length}`, from: p.from, to, label, main: p.main ?? false, caught: p.caught ?? false });
    }
  }

  /**
   * Mark the ways out of a decision with one label as the main line, both
   * those drawn already and the loose ends still to be.
   *
   * @param {string} from The decision.
   * @param {?string} label The label of the main way, or null for none.
   * @param {Array<{from: string, label: string}>} ports Loose ends.
   */
  #main(from, label, ports) {
    if (label === null) return;
    for (const e of this.#edges) if (e.from === from && e.label === label) e.main = true;
    for (const p of ports) if (p.from === from && p.label === label) p.main = true;
  }

  /**
   * Draw steps inside a new frame.
   *
   * @param {string} kind "loop-frame", "try-frame" or "catch-frame".
   * @param {string} label The frame's title.
   * @param {?object} step The step the title shows, for its lines, or
   * null.
   * @param {function(string): *} draw Draws what the frame holds, given
   * its id.
   * @return {*} What draw returns.
   */
  #framed(kind, label, step, draw) {
    const id = this.#node(kind, label, step);
    this.#frames.push(id);
    try {
      return draw(id);
    } finally {
      this.#frames.pop();
    }
  }

  /**
   * Draw steps in turn.
   *
   * @param {object[]} steps The steps.
   * @param {Array<{from: string, label: string}>} ports The ways in.
   * @param {?{breaks: object[], continues: object[]}} jumps Where break and
   * continue lead out of the nearest loop or switch, or null outside one.
   * @return {Array<{from: string, label: string}>} The ways out; none when
   * every way returns or jumps.
   */
  #seq(steps, ports, jumps) {
    for (const step of steps ?? []) ports = this.#step(step, ports, jumps);
    return ports;
  }

  /**
   * Draw one step.
   *
   * @param {object} step The step.
   * @param {Array<{from: string, label: string}>} ports The ways in.
   * @param {?{breaks: object[], continues: object[]}} jumps Where break and
   * continue lead.
   * @return {Array<{from: string, label: string}>} The ways out.
   */
  #step(step, ports, jumps) {
    const text = this.#text(step);
    switch (step.k) {
      case 'if':
        return this.#if(step, text, ports, jumps);
      case 'for':
      case 'while':
      case 'range':
        return this.#loop(step, text, ports);
      case 'dowhile':
        return this.#doWhile(step, text, ports);
      case 'switch':
        return this.#switch(step, text, ports, jumps);
      case 'try':
        return this.#try(step, ports, jumps);
      case 'return': {
        const id = this.#node('return', this.#mark(Flowchart.#block(text, this.#indent(step))) || 'return', step);
        this.#link(ports, id);
        return [];
      }
      case 'throw': {
        const id = this.#node('throw', Flowchart.#tidy(text) || 'throw', step);
        this.#link(ports, id);
        this.#tries.at(-1)?.push({ id, type: Flowchart.#thrown(text) });
        return [];
      }
      case 'break':
        if (!jumps) return ports;
        jumps.breaks.push(...ports);
        return [];
      case 'continue':
        if (!jumps) return ports;
        jumps.continues.push(...ports);
        return [];
      case 'goto': {
        const id = this.#node('jump', Flowchart.#tidy(text) || 'goto', step);
        this.#link(ports, id);
        return [];
      }
      default: {
        const label = Flowchart.#block(text, this.#indent(step));
        const id = this.#node('do', this.#mark(label) || '…', step);
        this.#nodes.at(-1).quiet = label !== '' && label.split('\n').every((l) => Flowchart.#isQuiet(l));
        this.#link(ports, id);
        return [{ from: id, label: '' }];
      }
    }
  }

  /**
   * Draw an if: a declaration in its head first, then the decision. The
   * way that carries on is the main line: the "no" of a chain of else-ifs,
   * the "no" past a body that returns or jumps, the "yes" when the "no"
   * leaves, and the "no" around a body without an else.
   *
   * @param {object} step The step.
   * @param {string} text Its head.
   * @param {Array<{from: string, label: string}>} ports The ways in.
   * @param {?object} jumps Where break and continue lead.
   * @return {Array<{from: string, label: string}>} The ways out.
   */
  #if(step, text, ports, jumps) {
    const { init, condition } = Flowchart.#condition(text, 'if');
    if (init !== '') {
      const first = this.#node('do', this.#mark(init), step);
      this.#link(ports, first);
      ports = [{ from: first, label: '' }];
    }
    const id = this.#node('if', this.#mark(condition) || 'if …', step);
    this.#link(ports, id);
    const yes = this.#seq(step.body, [{ from: id, label: 'yes' }], jumps);
    const no = step.else ? this.#seq(step.else, [{ from: id, label: 'no' }], jumps) : [{ from: id, label: 'no' }];
    const chain = step.else?.length === 1 && step.else[0].k === 'if';
    let main = null;
    if (chain || !step.else || (yes.length === 0 && no.length > 0)) main = 'no';
    else if (no.length === 0 && yes.length > 0) main = 'yes';
    const out = [...yes, ...no];
    this.#main(id, main, out);
    return out;
  }

  /**
   * Draw a for or while loop: a frame titled with the head, its body
   * starting at the top and its ways round meeting at "next iteration".
   *
   * @param {object} step The step.
   * @param {string} text The head.
   * @param {Array<{from: string, label: string}>} ports The ways in.
   * @return {Array<{from: string, label: string}>} The ways out: from the
   * frame when the loop is done, unless it never ends by itself, and the
   * breaks.
   */
  #loop(step, text, ports) {
    const head = Flowchart.#tidy(text);
    return this.#framed('loop-frame', this.#mark(head) || step.k, step, (frame) => {
      this.#link(ports, frame);
      const inner = { breaks: [], continues: [] };
      const round = [...this.#seq(step.body, [Flowchart.#TOP], inner), ...inner.continues];
      if (round.length > 0) this.#link(round, this.#node('next', 'next iteration', null));
      const done = Flowchart.#endless(head) ? [] : [{ from: frame, label: 'done', main: true }];
      return [...done, ...inner.breaks];
    });
  }

  /**
   * Draw a do-while loop: a frame titled "do", with the body first and, at
   * its foot, the question whether to go round again.
   *
   * @param {object} step The step.
   * @param {string} text The "while (…)" after the body.
   * @param {Array<{from: string, label: string}>} ports The ways in.
   * @return {Array<{from: string, label: string}>} The ways out.
   */
  #doWhile(step, text, ports) {
    const { condition } = Flowchart.#condition(text, 'while');
    return this.#framed('loop-frame', 'do', null, (frame) => {
      this.#link(ports, frame);
      const inner = { breaks: [], continues: [] };
      const body = this.#seq(step.body, [Flowchart.#TOP], inner);
      const again = condition ? `repeat while ${condition.slice(0, -1)}` : 'repeat while …';
      const id = this.#node('next', this.#mark(again), step);
      this.#link([...body, ...inner.continues], id);
      const endless = /^(true|1)$/.test(condition.slice(0, -1).trim());
      return [...(endless ? [] : [{ from: frame, label: 'done', main: true }]), ...inner.breaks];
    });
  }

  /**
   * Whether a loop's head says it never ends by itself, as "while (true)"
   * and "for (;;)" do.
   *
   * @param {string} head The head, tidied.
   * @return {boolean} True when only a break, return or throw ends it.
   */
  static #endless(head) {
    return /^while\s*\(\s*(true|1)\s*\)$/.test(head) || /^for\s*\([^;()]*;\s*;/.test(head);
  }

  /**
   * Draw a switch: one way per group of case labels, each case running on
   * into the next unless it breaks.
   *
   * @param {object} step The step.
   * @param {string} text Its head.
   * @param {Array<{from: string, label: string}>} ports The ways in.
   * @param {?object} jumps Where continue leads.
   * @return {Array<{from: string, label: string}>} The ways out.
   */
  #switch(step, text, ports, jumps) {
    const id = this.#node('switch', this.#mark(Flowchart.#tidy(text)) || 'switch', step);
    this.#link(ports, id);
    const inner = { breaks: [], continues: jumps?.continues ?? [] };
    let fall = [];
    let otherwise = true;
    for (const c of step.cases ?? []) {
      const label = Flowchart.#caseLabel(this.#text(c));
      if (label.split(', ').includes('default')) otherwise = false;
      fall = this.#seq(c.body, [{ from: id, label }, ...fall], inner);
    }
    const out = [...fall, ...inner.breaks];
    if (otherwise) out.push({ from: id, label: 'other' });
    return out;
  }

  /**
   * Draw a try block in a frame with its handlers hanging off it, each a
   * frame of its own titled with its catch, holding the handler's steps,
   * and reached by a dashed way; a handler that does nothing says it
   * ignores what it catches. Each throw inside leads to the handler that
   * catches it. A throw
   * no handler here catches is left to an enclosing try block, or leaves
   * the function.
   *
   * @param {object} step The step.
   * @param {Array<{from: string, label: string}>} ports The ways in.
   * @param {?object} jumps Where break and continue lead.
   * @return {Array<{from: string, label: string}>} The ways out.
   */
  #try(step, ports, jumps) {
    if (!step.body?.length) return ports; // nothing can throw
    const throws = [];
    this.#tries.push(throws);
    let frame;
    let out;
    try {
      [frame, out] = this.#framed('try-frame', 'try', null, (id) => [id, this.#seq(step.body, ports, jumps)]);
    } finally {
      this.#tries.pop();
    }
    const handlers = [];
    for (const c of step.cases ?? []) {
      const text = Flowchart.#tidy(this.#text(c)) || 'catch';
      const after = this.#framed('catch-frame', text, c, (handler) => {
        this.#link([{ from: frame, label: '', caught: true }], handler);
        handlers.push({ id: handler, text });
        const body = this.#seq(c.body, [Flowchart.#TOP], jumps);
        if (!body.includes(Flowchart.#TOP)) return body;
        // A handler that does nothing is left from its frame.
        if (!c.body?.length) this.#nodes.find((n) => n.id === handler).label = `${text}\nignored`;
        return [...body.filter((p) => p !== Flowchart.#TOP), { from: handler, label: '' }];
      });
      out.push(...after);
    }
    for (const t of throws) {
      const handler = handlers.find((h) => Flowchart.#catches(h.text, t.type));
      if (!handler) {
        this.#tries.at(-1)?.push(t);
        continue;
      }
      this.#nodes.find((n) => n.id === t.id).exits = false;
      this.#link([{ from: t.id, label: '' }], handler.id);
    }
    return out;
  }

  /**
   * The source text of a step.
   *
   * @param {object} step The step.
   * @return {string} The text, or "" without the source.
   */
  #text(step) {
    return this.#source && step.s ? this.#source.slice(this.#line, step.s) : '';
  }

  /**
   * How far the line a step starts on is indented, so the lines after it
   * keep their indentation relative to it.
   *
   * @param {object} step The step.
   * @return {number} The number of columns, a tab counting as four.
   */
  #indent(step) {
    if (!this.#source || !step.s) return 0;
    const before = this.#source.slice(this.#line, [0, step.s[0]]);
    const line = before.slice(before.lastIndexOf('\n') + 1);
    return Flowchart.#columns(line.match(/^[ \t]*/)[0]);
  }

  /**
   * Mark the lines of a label that call the function itself.
   *
   * @param {string} label The label.
   * @return {string} The label, with RECURSION after each such line.
   */
  #mark(label) {
    const call = new RegExp(`(^|[^\\w.>:])${this.#name.replace(/[^\w]/g, '\\$&')}\\s*\\(`);
    return label
      .split('\n')
      .map((l) => (call.test(l) ? `${l}${Flowchart.RECURSION}` : l))
      .join('\n');
  }

  /**
   * The width of some leading space.
   *
   * @param {string} space Spaces and tabs.
   * @return {number} Its columns, a tab counting as four.
   */
  static #columns(space) {
    let n = 0;
    for (const ch of space) n += ch === '\t' ? 4 : 1;
    return n;
  }

  /**
   * Text as written, line by line: each line trimmed, blank lines dropped,
   * and a trailing brace or semicolon taken off.
   *
   * @param {string} text The text.
   * @return {string} The tidied text.
   */
  static #tidy(text) {
    return text
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => l !== '')
      .join('\n')
      .replace(/\s*[{;]\s*$/, '');
  }

  /**
   * A block of statements, every line in full, without their semicolons.
   * A line keeps its indentation past the first line's, as no-break spaces
   * so the drawing keeps them: a statement over several lines keeps its
   * shape.
   *
   * @param {string} text The statements.
   * @param {number} indent The first line's indentation.
   * @return {string} Their lines.
   */
  static #block(text, indent) {
    return Flowchart.#uncomment(text)
      .split('\n')
      .map((l, i) => {
        const body = l.trim().replace(/\s*;$/, '');
        if (i === 0 || body === '') return body;
        const extra = Flowchart.#columns(l.match(/^[ \t]*/)[0]) - indent;
        return extra > 0 ? `${' '.repeat(extra)}${body}` : body;
      })
      .filter((l) => l !== '')
      .join('\n');
  }

  /**
   * Text without its comments, so a step says what it does; a line holding
   * only a comment goes, and so does a comment at the end of a line.
   * Quotes are respected, so "//" in a string stays.
   *
   * @param {string} text The text.
   * @return {string} The text without comments.
   */
  static #uncomment(text) {
    let out = '';
    let quote = null;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quote !== null) {
        out += ch;
        if (ch === '\\') out += text[++i] ?? '';
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        out += ch;
      } else if (text.startsWith('//', i)) {
        while (i < text.length && text[i] !== '\n') i++;
        i--;
      } else if (text.startsWith('/*', i)) {
        const end = text.indexOf('*/', i + 2);
        i = end < 0 ? text.length : end + 1;
      } else {
        out += ch;
      }
    }
    return out
      .split('\n')
      .map((l) => l.replace(/\s+$/, ''))
      .filter((l) => l.trim() !== '')
      .join('\n');
  }

  /**
   * Whether a line only declares a variable without giving it a value, or
   * discards one, such as "Parser parser" or "(void)unused": nothing a
   * reader of the flow needs.
   *
   * @param {string} line The line.
   * @return {boolean} True for such a line.
   */
  static #isQuiet(line) {
    const l = line.trim();
    if (/^(delete|co_await|co_yield|co_return|return|throw|goto)\b/.test(l)) return false;
    return /^\(void\)\s*[\w.:>-]+$/.test(l) || /^(const\s+)?[A-Za-z_][\w:]*(<[^()=]*>)?[\s*&]+[A-Za-z_]\w*$/.test(l);
  }

  /**
   * The condition of an if or while, without the keyword and brackets:
   * "if (x > 0)" gives "x > 0?". A declaration before it, as in
   * "if (auto y = f(); y > 0)", is given apart. A long condition is broken
   * at its top-level && and ||, one part a line.
   *
   * @param {string} text The head.
   * @param {string} keyword "if" or "while".
   * @return {{init: string, condition: string}} The declaration, or "";
   * and the condition as a question, or "" for no text.
   */
  static #condition(text, keyword) {
    let t = Flowchart.#tidy(text);
    if (t === '') return { init: '', condition: '' };
    t = t.replace(new RegExp(`^${keyword}\\s*(constexpr\\s*)?`), '').replace(/^!?\s*consteval\s*/, '');
    if (t.startsWith('(') && t.endsWith(')')) t = t.slice(1, -1).trim();
    const parts = Flowchart.#topLevel(t, /;/);
    const init = parts.length > 1 ? parts.slice(0, -1).join(';').trim() : '';
    const condition = (parts.at(-1) ?? '').trim();
    return { init, condition: `${Flowchart.#wrap(condition)}?` };
  }

  /**
   * Break a long condition before its top-level && and || operators.
   *
   * @param {string} condition The condition.
   * @return {string} The condition, a line per part when it is long.
   */
  static #wrap(condition) {
    if (condition.split('\n').every((l) => l.length <= Flowchart.WRAP)) return condition;
    const flat = condition.replace(/\s*\n\s*/g, ' ');
    const parts = Flowchart.#topLevel(flat, /&&|\|\|/, true);
    return parts.length > 1 ? parts.map((p) => p.trim()).join('\n') : condition;
  }

  /**
   * Split text at a separator that is outside brackets and quotes.
   *
   * @param {string} text The text.
   * @param {RegExp} separator The separator.
   * @param {boolean} [keep] Whether to begin each part after the first with
   * its separator.
   * @return {string[]} The parts.
   */
  static #topLevel(text, separator, keep = false) {
    const parts = [];
    let depth = 0;
    let quote = null;
    let from = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quote !== null) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      else if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth--;
      else if (depth === 0) {
        const m = text.slice(i).match(separator);
        if (m && m.index === 0) {
          parts.push(text.slice(from, i));
          from = keep ? i : i + m[0].length;
          i += m[0].length - 1;
        }
      }
    }
    parts.push(text.slice(from));
    return parts;
  }

  /**
   * The type a throw throws, as far as its text tells: the name before
   * the brackets of "throw std::invalid_argument(…)", "int" for a number,
   * and "" for a rethrow or no text.
   *
   * @param {string} text The throw.
   * @return {string} The type's name, unqualified.
   */
  static #thrown(text) {
    const what = text.replace(/^throw\b\s*/, '').trim();
    if (/^[-\d]/.test(what)) return 'int';
    const m = what.match(/^([A-Za-z_][\w:]*)/);
    return m ? m[1].split('::').pop() : '';
  }

  /**
   * Whether a handler catches a type: catch (...) catches everything, and
   * a handler naming the type catches it. A type the text does not tell is
   * caught only by catch (...).
   *
   * @param {string} handler The handler's head, such as
   * "catch (const std::invalid_argument &e)".
   * @param {string} type The thrown type, unqualified, or "".
   * @return {boolean} True when it catches it.
   */
  static #catches(handler, type) {
    const m = handler.match(/^catch\s*\((.*)\)$/s);
    if (!m) return false;
    const param = m[1].trim();
    if (param === '...') return true;
    if (type === '') return false;
    const names = param.match(/[A-Za-z_][\w:]*/g) ?? [];
    return names.some((n) => n.split('::').pop() === type);
  }

  /**
   * The values of a case's labels: "case 1: case 2:" becomes "1, 2".
   *
   * @param {string} text The labels.
   * @return {string} The values, or "case" without the text.
   */
  static #caseLabel(text) {
    if (text === '') return 'case';
    const values = [...text.matchAll(/\bcase\s+(.+?)\s*(?<!:):(?!:)/g)].map((m) => m[1].replace(/\s+/g, ' '));
    if (/\bdefault\s*:/.test(text)) values.push('default');
    return values.join(', ') || 'case';
  }
}
