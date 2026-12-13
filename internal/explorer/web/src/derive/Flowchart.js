/**
 * Turns a function's control flow, as the graph records it, into a
 * flowchart: steps as boxes, from a start to an end, with the ways between
 * them. A branch has a "yes" and a "no" way; a loop's body leads back to its
 * head; break and continue go where they lead in C++, and a case of a
 * switch runs on into the next unless it ends in a break or return. The
 * text of each step comes from the source, when the site has it.
 */
export class Flowchart {
  /** The boxes made so far. @type {Array<{id: string, kind: string, label: string, lines: ?number[]}>} */
  #nodes = [];

  /** The ways made so far. @type {Array<{id: string, from: string, to: string, label: string}>} */
  #edges = [];

  /** The source, or null when the site has none. @type {?SourceText} */
  #source;

  /** The line the definition starts on, which spans count from. @type {number} */
  #line;

  /**
   * Start a flowchart of one function.
   *
   * @param {Entity} entity The function.
   * @param {?SourceText} source The file it is defined in, or null.
   */
  constructor(entity, source) {
    this.#source = source;
    this.#line = entity.def?.line ?? 1;
  }

  /**
   * Draw a function's flowchart.
   *
   * @param {Entity} entity The function.
   * @param {?SourceText} source The file it is defined in, or null for
   * boxes that only say what kind of step they are.
   * @return {{nodes: Array<{id: string, kind: string, label: string, lines: ?number[]}>, edges: Array<{id: string, from: string, to: string, label: string}>}}
   * The boxes, each with its kind (start, end, do, if, loop, switch, case,
   * try, catch, return, throw or jump), label and source lines, and the
   * ways between them, labelled where there is a choice.
   */
  static build(entity, source) {
    return new Flowchart(entity, source).#build(entity);
  }

  /**
   * Draw the whole function, from start to end.
   *
   * @param {Entity} entity The function.
   * @return {{nodes: object[], edges: object[]}} The boxes and ways.
   */
  #build(entity) {
    this.#nodes.push({ id: 'start', kind: 'start', label: entity.name, lines: entity.def ? [entity.def.line, entity.def.line] : null });
    const out = this.#seq(entity.flow, [{ from: 'start', label: '' }], null);
    this.#link(out, 'end');
    if (this.#edges.some((e) => e.to === 'end')) this.#nodes.push({ id: 'end', kind: 'end', label: 'end', lines: null });
    return { nodes: this.#nodes, edges: this.#edges };
  }

  /**
   * Add a box.
   *
   * @param {string} kind The kind of box.
   * @param {string} label Its text.
   * @param {object} step The step it shows, for its lines.
   * @return {string} Its id.
   */
  #node(kind, label, step) {
    const id = `n${this.#nodes.length}`;
    const lines = this.#source && step.s ? this.#source.linesOf(this.#line, step.s) : null;
    this.#nodes.push({ id, kind, label, lines });
    return id;
  }

  /**
   * Lead every loose end to a box.
   *
   * @param {Array<{from: string, label: string}>} ports The loose ends.
   * @param {string} to The box.
   */
  #link(ports, to) {
    for (const p of ports) {
      const label = p.label ?? '';
      if (this.#edges.some((e) => e.from === p.from && e.to === to && e.label === label)) continue;
      this.#edges.push({ id: `e${this.#edges.length}`, from: p.from, to, label });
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
      case 'if': {
        const id = this.#node('if', Flowchart.#condition(text, 'if') || 'if …', step);
        this.#link(ports, id);
        const yes = this.#seq(step.body, [{ from: id, label: 'yes' }], jumps);
        const no = step.else ? this.#seq(step.else, [{ from: id, label: 'no' }], jumps) : [{ from: id, label: 'no' }];
        return [...yes, ...no];
      }
      case 'for':
      case 'while':
      case 'range': {
        const id = this.#node('loop', Flowchart.#tidy(text) || step.k, step);
        this.#link(ports, id);
        const inner = { breaks: [], continues: [] };
        const each = step.k === 'range' ? 'each' : 'yes';
        this.#link(this.#seq(step.body, [{ from: id, label: each }], inner), id);
        this.#link(inner.continues, id);
        return [{ from: id, label: step.k === 'range' ? 'done' : 'no' }, ...inner.breaks];
      }
      case 'dowhile': {
        const first = this.#nodes.length;
        const inner = { breaks: [], continues: [] };
        const body = this.#seq(step.body, ports, inner);
        const id = this.#node('if', Flowchart.#condition(text, 'while') || 'while …', step);
        this.#link([...body, ...inner.continues], id);
        const head = this.#nodes[first]?.id ?? id;
        this.#link([{ from: id, label: 'yes' }], head);
        return [{ from: id, label: 'no' }, ...inner.breaks];
      }
      case 'switch': {
        const id = this.#node('switch', Flowchart.#tidy(text) || 'switch', step);
        this.#link(ports, id);
        const inner = { breaks: [], continues: jumps?.continues ?? [] };
        let fall = [];
        let otherwise = true;
        for (const c of step.cases ?? []) {
          const label = Flowchart.#caseLabel(this.#text(c));
          if (label === 'default' || label.split(', ').includes('default')) otherwise = false;
          fall = this.#seq(c.body, [{ from: id, label }, ...fall], inner);
        }
        const out = [...fall, ...inner.breaks];
        if (otherwise) out.push({ from: id, label: 'other' });
        return out;
      }
      case 'try': {
        const id = this.#node('try', 'try', step);
        this.#link(ports, id);
        const out = this.#seq(step.body, [{ from: id, label: '' }], jumps);
        for (const c of step.cases ?? []) {
          const handler = this.#node('catch', Flowchart.#tidy(this.#text(c)) || 'catch', c);
          this.#link([{ from: id, label: 'throws' }], handler);
          out.push(...this.#seq(c.body, [{ from: handler, label: '' }], jumps));
        }
        return out;
      }
      case 'return': {
        const id = this.#node('return', Flowchart.#tidy(text) || 'return', step);
        this.#link(ports, id);
        this.#link([{ from: id, label: '' }], 'end');
        return [];
      }
      case 'throw': {
        const id = this.#node('throw', Flowchart.#tidy(text) || 'throw', step);
        this.#link(ports, id);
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
        const id = this.#node('do', Flowchart.#block(text) || '…', step);
        this.#link(ports, id);
        return [{ from: id, label: '' }];
      }
    }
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
   * Text as written, line by line: each line trimmed, blank lines dropped,
   * and a trailing brace or semicolon taken off. Nothing is shortened: a
   * flowchart is only useful if its steps say all they do.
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
   *
   * @param {string} text The statements.
   * @return {string} Their lines, trimmed.
   */
  static #block(text) {
    return text
      .split('\n')
      .map((l) => l.trim().replace(/\s*;$/, ''))
      .filter((l) => l !== '')
      .join('\n');
  }

  /**
   * The condition of an if or while, without the keyword and brackets:
   * "if (x > 0)" becomes "x > 0?". A condition over several lines keeps
   * them.
   *
   * @param {string} text The head.
   * @param {string} keyword "if" or "while".
   * @return {string} The condition as a question, or "" for no text.
   */
  static #condition(text, keyword) {
    let t = Flowchart.#tidy(text);
    if (t === '') return '';
    t = t.replace(new RegExp(`^${keyword}\\s*(constexpr\\s*)?`), '').replace(/^!?\s*consteval\s*/, '');
    if (t.startsWith('(') && t.endsWith(')')) t = t.slice(1, -1).trim();
    return `${t}?`;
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
