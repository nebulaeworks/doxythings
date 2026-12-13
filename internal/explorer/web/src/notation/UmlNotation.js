import { UmlText } from './UmlText.js';

/**
 * Decides how each box looks in UML class-diagram style and how big it is:
 *
 * - a type is a class box: its stereotype and name, then a body. Closed, the
 *   body holds an ellipsis when there is anything inside; open, it has
 *   compartments for the attributes, the operations and any nested types,
 *   whose members are rows that lines can start and end at;
 * - a scope, such as a namespace, is a package: a folder with a tab;
 * - anything else, such as a free function or a variable, is a small box
 *   holding the member as UML writes it.
 *
 * Layout engines ask it for sizes and padding; the renderer asks it for the
 * figure to draw. An open type whose members are all closed lays its members
 * out itself, as rows, so a layout engine treats it as a single box, unless
 * the notation is made without rows, as the inside view's is: there every
 * member is a box of its own.
 *
 * A class with an inside view gets a mark in the corner of its head, a small
 * magnifying glass, which opens the inside view when clicked.
 */
export class UmlNotation {
  /**
   * A line of text. x is from the left of the box unless anchor is "middle",
   * which centres it; y is the middle of the line.
   *
   * tone, when set, colours it: "warn" for what probably wants changing,
   * "accent" for what may.
   *
   * @typedef {{text: string, x: number, y: number, anchor: string, size: number, bold: boolean, italic: boolean, underline: boolean, muted: boolean, tone: ?string}} FigureText
   */

  /**
   * What to draw in a box: its shape ("class", "package", "item" or "row"),
   * the core class whose colour fills it, the heights of the lines across it
   * that separate compartments, and its texts. open is true for a box drawn
   * around other boxes. mark, when set, is where the inside view's mark goes.
   *
   * @typedef {{shape: string, fill: string, rounded: boolean, open: boolean, tab: ?{width: number, height: number}, rules: number[], texts: FigureText[], mark: ?{x: number, y: number, size: number}}} Figure
   */

  /** The space between text and the sides of a box. @type {number} */
  static SIDE = 10;

  /** The height of a line of text in a closed class's body. @type {number} */
  static LINE = 16;

  /** The height of a member row in an open class. @type {number} */
  static ROW = 18;

  /** The widest a line of text may be before it is cut short. @type {number} */
  static MAX_TEXT = 320;

  /** The height of a package's tab when it is open, with the name in it. @type {number} */
  static TAB_OPEN = 20;

  /** The height of a package's tab when it is closed. @type {number} */
  static TAB_CLOSED = 8;

  /** The space between the texts after a member's name. @type {number} */
  static GAP = 8;

  /** The size of the inside view's mark. @type {number} */
  static MARK = 12;

  /** The space between the mark and the corner of the box. @type {number} */
  static MARK_INSET = 4;

  /** The height of a box holding one member. @type {number} */
  static ITEM_HEIGHT = 26;

  /** The space around the boxes inside an open box. @type {number} */
  static INSET = 12;

  /** The extra space at the foot of an open box for its ellipsis. @type {number} */
  static MORE = 12;

  /** The space above and below the lines of a compartment. @type {number} */
  static #PAD = 3;

  /** The height of an empty compartment. @type {number} */
  static #EMPTY = 8;

  /** The space above and below a class's name. @type {number} */
  static #HEAD_PAD = 5;

  /** The graph, which knows each entity kind's core class. @type {Graph} */
  #graph;

  /** Measures text in pixels. @type {function(string, string): number} */
  #measure;

  /** Writes members as UML does. @type {UmlText} */
  #text;

  /** The plan of each box, worked out once. @type {WeakMap<ViewNode, object>} */
  #plans = new WeakMap();

  /** Whether an open class lays its members out as rows. @type {boolean} */
  #rows;

  /** Whether a class's head carries the inside view's mark. @type {function(Entity): boolean} */
  #marked;

  /** A short note written after a member, or "" for none. @type {function(Entity): string} */
  #note;

  /** A word or two flagging a member, or null for none. @type {function(Entity): ?{text: string, tone: string}} */
  #flag;

  /**
   * Create the notation.
   *
   * @param {Graph} graph The graph the views come from.
   * @param {function(string, string): number} measure Returns the width in
   * pixels of a text in a CSS font, such as "600 12px system-ui".
   * @param {{rows: ?boolean, marked: ?function(Entity): boolean, note: ?function(Entity): string, flag: ?function(Entity): ?{text: string, tone: string}}} [options]
   * rows: false draws every member of an open class as a box of its own
   * (true by default); marked: which classes get the inside view's mark
   * (none by default); note: a short quiet text after a member drawn as a
   * box (none by default); flag: a coloured word or two before the note,
   * with its tone, "warn" or "accent" (none by default).
   */
  constructor(graph, measure, options = {}) {
    this.#graph = graph;
    this.#measure = measure;
    this.#text = new UmlText(graph);
    this.#rows = options.rows ?? true;
    this.#marked = options.marked ?? (() => false);
    this.#note = options.note ?? (() => '');
    this.#flag = options.flag ?? (() => null);
  }

  /**
   * The CSS font of a text.
   *
   * @param {number} size The size in pixels.
   * @param {boolean} bold Whether it is bold.
   * @param {boolean} italic Whether it is in italics.
   * @return {string} The font.
   */
  static font(size, bold = false, italic = false) {
    return `${italic ? 'italic ' : ''}${bold ? '600 ' : ''}${size}px system-ui, sans-serif`;
  }

  /**
   * Whether a box lays out what is inside it itself, as the rows of a class.
   * A layout engine then treats it as one box of the size given by size().
   *
   * @param {ViewNode} node The box.
   * @return {boolean} True for an open type whose shown members are all closed.
   */
  ownsLayout(node) {
    return (
      this.#rows &&
      node.kindClass === 'type' &&
      node.children.length > 0 &&
      node.children.every((c) => c.children.length === 0)
    );
  }

  /**
   * The size of a box a layout engine treats as one: a closed box, or one
   * that lays out its own contents.
   *
   * @param {ViewNode} node The box.
   * @return {{width: number, height: number}} The size in pixels.
   */
  size(node) {
    const plan = this.#plan(node);
    return { width: plan.width, height: plan.height };
  }

  /**
   * The space an open box leaves around the boxes inside it. The top leaves
   * room for the box's name.
   *
   * @param {ViewNode} node The box.
   * @return {{top: number, left: number, bottom: number, right: number}} The
   * padding in pixels.
   */
  padding(node) {
    const inset = UmlNotation.INSET;
    const bottom = this.#marksMore(node) ? inset + UmlNotation.MORE : inset;
    return { top: this.#plan(node).headHeight + inset, left: inset, bottom, right: inset };
  }

  /**
   * Whether an open box shows an ellipsis at its foot, because something
   * directly inside it is still closed away, as in a namespace that shows
   * only the namespaces in it.
   *
   * @param {ViewNode} node The box.
   * @return {boolean} True for an open package with more inside.
   */
  #marksMore(node) {
    return node.kindClass === 'scope' && node.children.length > 0 && node.closedInside;
  }

  /**
   * The narrowest an open box may be, so its name fits.
   *
   * @param {ViewNode} node The box.
   * @return {number} The width in pixels.
   */
  minWidth(node) {
    return this.#plan(node).width;
  }

  /**
   * Where lines meet each row of a box that lays out its own contents.
   *
   * @param {ViewNode} node A box for which ownsLayout() is true.
   * @return {{id: string, y: number}[]} Each row's id and the height of its
   * middle, from the top of the box.
   */
  anchors(node) {
    return this.#plan(node).rows.map((r) => ({ id: r.node.id, y: r.y + UmlNotation.ROW / 2 }));
  }

  /**
   * Place the rows of a box that lays out its own contents.
   *
   * @param {ViewNode} node A box for which ownsLayout() is true.
   * @param {{x: number, y: number, width: number, height: number}} box Where
   * the box went.
   * @return {Map<string, {x: number, y: number, width: number, height: number}>}
   * Where each row goes, by id, in the same space as box.
   */
  placeInside(node, box) {
    const out = new Map();
    for (const r of this.#plan(node).rows)
      out.set(r.node.id, { x: box.x + 1, y: box.y + r.y, width: box.width - 2, height: UmlNotation.ROW });
    return out;
  }

  /**
   * Whether a point in a box is on its inside view's mark, with a little
   * room around it so it is easy to hit.
   *
   * @param {ViewNode} node The box.
   * @param {number} x The distance from the box's left side, in pixels.
   * @param {number} y The distance from the box's top, in pixels.
   * @param {number} width The box's width, from the layout.
   * @return {boolean} True when the point is on the mark.
   */
  markAt(node, x, y, width) {
    const mark = this.#markPlace(node, width);
    if (mark === null) return false;
    const slack = 3;
    return x >= mark.x - slack && x <= mark.x + mark.size + slack && y >= mark.y - slack && y <= mark.y + mark.size + slack;
  }

  /**
   * How much of a box's top-right corner the inside view's mark takes, so
   * that other marks can sit beside it.
   *
   * @param {ViewNode} node The box.
   * @return {number} The width in pixels from the right side, or 0 when the
   * box has no mark.
   */
  markRoom(node) {
    return this.#plan(node).mark ? UmlNotation.MARK + UmlNotation.MARK_INSET + 2 : 0;
  }

  /**
   * Where the inside view's mark goes in a box.
   *
   * @param {ViewNode} node The box.
   * @param {number} width The box's width.
   * @return {?{x: number, y: number, size: number}} Its place from the box's
   * top-left corner, or null when the box has no mark.
   */
  #markPlace(node, width) {
    if (!this.#plan(node).mark) return null;
    const N = UmlNotation;
    return { x: width - N.MARK - N.MARK_INSET, y: N.MARK_INSET, size: N.MARK };
  }

  /**
   * What to draw in a box of a given size.
   *
   * @param {ViewNode} node The box.
   * @param {number} width Its width, from the layout.
   * @param {number} height Its height, from the layout.
   * @return {Figure} The figure.
   */
  figure(node, width, height) {
    const plan = this.#plan(node);
    const mid = (text) => ({ ...text, x: width / 2, anchor: 'middle' });
    const base = { fill: plan.fill, rounded: false, open: node.children.length > 0, tab: null, mark: null };
    switch (plan.shape) {
      case 'row':
        return { ...base, shape: 'row', rules: [], texts: plan.head.map((t) => ({ ...t, x: UmlNotation.SIDE - 1 })) };
      case 'package': {
        const open = node.children.length > 0;
        const tabWidth = open ? plan.tabWidth : Math.min(Math.max(24, width * 0.35), 60);
        const tabHeight = open ? UmlNotation.TAB_OPEN : UmlNotation.TAB_CLOSED;
        const texts = open
          ? plan.head.map((t) => ({ ...t, x: 8, anchor: 'start' }))
          : plan.head.map((t) => mid({ ...t, y: t.y + (height - plan.height) / 2 }));
        if (this.#marksMore(node))
          texts.push(mid({ ...this.#line('…', height - UmlNotation.INSET, { muted: true, bold: true }) }));
        return { ...base, shape: 'package', tab: { width: tabWidth, height: tabHeight }, rules: [], texts };
      }
      case 'class':
        return {
          ...base,
          shape: 'class',
          mark: this.#markPlace(node, width),
          rules: plan.rules,
          texts: [
            ...plan.head.map(mid),
            ...plan.lines.map(mid),
          ],
        };
      default: {
        const left = base.open || plan.tail.length > 0;
        const texts = plan.head.map((t) => (left ? { ...t, x: UmlNotation.SIDE, anchor: 'start' } : mid(t)));
        let x = width - UmlNotation.SIDE;
        for (const t of [...plan.tail].reverse()) {
          texts.push({ ...t, x, anchor: 'end' });
          x -= t.width + UmlNotation.GAP;
        }
        return { ...base, shape: 'item', rounded: node.kindClass === 'callable', rules: [], texts };
      }
    }
  }

  /**
   * Work out a box's shape, texts and natural size, once per box.
   *
   * @param {ViewNode} node The box.
   * @return {object} The plan.
   */
  #plan(node) {
    let plan = this.#plans.get(node);
    if (!plan) {
      plan = this.#makePlan(node);
      this.#plans.set(node, plan);
    }
    return plan;
  }

  /**
   * Work out a box's plan.
   *
   * @param {ViewNode} node The box.
   * @return {object} The plan: shape, fill, head (texts), headHeight, width,
   * height, and for classes the body's lines, the rules and the rows.
   */
  #makePlan(node) {
    if (node.parent !== null && this.ownsLayout(node.parent)) return this.#rowPlan(node);
    if (node.kindClass === 'scope') return this.#packagePlan(node);
    if (node.kindClass === 'type') return this.#withMark(node, this.#classPlan(node));
    return this.#itemPlan(node);
  }

  /**
   * The name of a box, with how many entities inside it are not shown.
   *
   * @param {ViewNode} node The box.
   * @param {string} name The text to start from.
   * @return {string} The name.
   */
  #counted(node, name) {
    return node.hidden > 0 ? `${name} (${node.hidden})` : name;
  }

  /**
   * Make a line of text, cut short with an ellipsis if it is too wide.
   *
   * @param {string} text The text.
   * @param {number} y The middle of the line.
   * @param {object} [style] size, bold, italic, underline and muted.
   * @return {FigureText} The text, with its width in `width`.
   */
  #line(text, y, style = {}) {
    const t = { size: 12, bold: false, italic: false, underline: false, muted: false, tone: null, ...style };
    const font = UmlNotation.font(t.size, t.bold, t.italic);
    let shown = text;
    if (this.#measure(shown, font) > UmlNotation.MAX_TEXT) {
      let lo = 0;
      let hi = text.length;
      while (lo < hi) {
        const m = Math.ceil((lo + hi) / 2);
        if (this.#measure(`${text.slice(0, m)}…`, font) <= UmlNotation.MAX_TEXT) lo = m;
        else hi = m - 1;
      }
      shown = `${text.slice(0, lo)}…`;
    }
    return { ...t, text: shown, x: 0, y, anchor: 'start', width: this.#measure(shown, font) };
  }

  /**
   * The width a box needs for its texts.
   *
   * @param {FigureText[]} texts The texts.
   * @param {number} min The narrowest the box may be.
   * @return {number} The width in pixels.
   */
  #widthFor(texts, min) {
    return Math.ceil(Math.max(min, ...texts.map((t) => t.width + 2 * UmlNotation.SIDE)));
  }

  /**
   * The plan of a member drawn as a row of an open class.
   *
   * @param {ViewNode} node The member's box.
   * @return {object} The plan.
   */
  #rowPlan(node) {
    const entity = node.entity;
    const head = [this.#line(this.#text.member(entity), UmlNotation.ROW / 2, this.#text.style(entity))];
    return {
      shape: 'row',
      fill: node.kindClass,
      head,
      headHeight: UmlNotation.ROW,
      width: this.#widthFor(head, 40),
      height: UmlNotation.ROW,
    };
  }

  /**
   * The plan of a scope, drawn as a package. Open, its name sits in the tab;
   * closed, in the body under a small tab.
   *
   * @param {ViewNode} node The box.
   * @return {object} The plan.
   */
  #packagePlan(node) {
    const stereotype = this.#text.stereotype(node.entity);
    const name = this.#counted(node, node.entity.name);
    if (node.children.length > 0) {
      const tab = UmlNotation.TAB_OPEN;
      const head = [this.#line(stereotype ? `${stereotype} ${name}` : name, tab / 2, { bold: true })];
      const tabWidth = Math.ceil(head[0].width + 16);
      return { shape: 'package', fill: 'scope', head, headHeight: tab, tabWidth, width: tabWidth + 24, height: tab };
    }
    const top = UmlNotation.TAB_CLOSED + 7;
    const head = [];
    if (stereotype) head.push(this.#line(stereotype, top + 7, { size: 11, muted: true }));
    head.push(this.#line(name, top + (stereotype ? 22 : 8), { bold: true }));
    const height = top + (stereotype ? 30 : 16) + 7;
    return { shape: 'package', fill: 'scope', head, headHeight: height, width: this.#widthFor(head, 84), height };
  }

  /**
   * The head of a class: its stereotype and its name.
   *
   * @param {ViewNode} node The box.
   * @return {{head: FigureText[], height: number}} The texts and the height
   * they take.
   */
  #classHead(node) {
    const entity = node.entity;
    const stereotype = this.#text.stereotype(entity);
    const name = node.children.length > 0 ? this.#counted(node, entity.name) : entity.name;
    let y = UmlNotation.#HEAD_PAD;
    const head = [];
    if (stereotype) {
      head.push(this.#line(stereotype, y + 7, { size: 11, muted: true }));
      y += 14;
    }
    head.push(this.#line(name, y + 8, { bold: true, italic: Boolean(entity.attrs.abstract) }));
    y += 16 + UmlNotation.#HEAD_PAD;
    return { head, height: y };
  }

  /**
   * Sort members into UML's compartments: attributes, operations, and then
   * anything else, such as nested types. The last is left out when empty.
   *
   * @param {ViewNode[]} items The members' boxes, in order.
   * @return {ViewNode[][]} The compartments.
   */
  #compartments(items) {
    const groups = [[], [], []];
    for (const item of items) {
      const kindClass = item.kindClass;
      groups[kindClass === 'variable' ? 0 : kindClass === 'callable' ? 1 : 2].push(item);
    }
    return groups[2].length > 0 ? groups : groups.slice(0, 2);
  }

  /**
   * The plan of a type, drawn as a UML class. Closed, it is its name and a
   * body holding only an ellipsis, which says there is more inside; open, the
   * members drawn inside it become its rows when it lays them out itself, or
   * it is a frame with its name on top otherwise.
   *
   * @param {ViewNode} node The box.
   * @return {object} The plan.
   */
  #classPlan(node) {
    const N = UmlNotation;
    const pad = UmlNotation.#PAD;
    const empty = UmlNotation.#EMPTY;
    if (node.children.length === 0) {
      const { head, height: headHeight } = this.#classHead(node);
      const lines = [];
      let height = headHeight + empty;
      if (node.hidden > 0) {
        lines.push(this.#line('…', headHeight + pad + N.LINE / 2, { muted: true, bold: true }));
        height = headHeight + 2 * pad + N.LINE;
      }
      return { shape: 'class', fill: 'type', head, headHeight, lines, rules: [headHeight], rows: [], width: this.#widthFor(head, 100), height };
    }
    const { head, height: headHeight } = this.#classHead(node);
    if (!this.ownsLayout(node))
      return { shape: 'class', fill: 'type', head, headHeight, lines: [], rules: [headHeight], rows: [], width: this.#widthFor(head, 100), height: headHeight };
    const rules = [];
    const measured = [];
    const rows = [];
    let y = headHeight;
    for (const group of this.#compartments(node.children)) {
      rules.push(y);
      if (group.length === 0) {
        y += empty;
        continue;
      }
      y += pad;
      for (const child of group) {
        rows.push({ node: child, y });
        measured.push(this.#line(this.#text.member(child.entity), 0, this.#text.style(child.entity)));
        y += N.ROW;
      }
      y += pad;
    }
    // The rows draw their own text; the class only measures it.
    return { shape: 'class', fill: 'type', head, headHeight, lines: [], rules, rows, width: this.#widthFor([...head, ...measured], 100), height: y };
  }

  /**
   * Give a class's plan the inside view's mark when it has one, widening
   * the box so the name, which is centred, stays clear of it.
   *
   * @param {ViewNode} node The class's box.
   * @param {object} plan Its plan.
   * @return {object} The plan, marked or not.
   */
  #withMark(node, plan) {
    if (!this.#marked(node.entity)) return { ...plan, mark: false };
    const room = 2 * (UmlNotation.MARK + UmlNotation.MARK_INSET + 2);
    const name = Math.max(...plan.head.map((t) => t.width + 2 * UmlNotation.SIDE));
    return { ...plan, mark: true, width: Math.max(plan.width, Math.ceil(name + room)) };
  }

  /**
   * The plan of anything else, such as a function or a variable: a box with
   * the member written as UML does.
   *
   * @param {ViewNode} node The box.
   * @return {object} The plan.
   */
  #itemPlan(node) {
    const entity = node.entity;
    const h = UmlNotation.ITEM_HEIGHT;
    const head = [this.#line(this.#counted(node, this.#text.member(entity)), h / 2, this.#text.style(entity))];
    const tail = [];
    const flag = this.#flag(entity);
    if (flag) tail.push(this.#line(flag.text, h / 2, { size: 11, bold: true, tone: flag.tone }));
    const text = this.#note(entity);
    if (text) tail.push(this.#line(text, h / 2, { size: 11, muted: true }));
    const width =
      tail.length === 0
        ? this.#widthFor(head, 60)
        : Math.ceil(head[0].width + tail.reduce((sum, t) => sum + t.width + UmlNotation.GAP + 4, 0) + 2 * UmlNotation.SIDE);
    return { shape: 'item', fill: node.kindClass, head, headHeight: h, tail, width, height: h };
  }
}
