import { Component } from './Component.js';
import { Dom } from './Dom.js';
import { RelationSwatch } from './RelationSwatch.js';

/**
 * The help: what the picture's marks mean (the UML shapes of boxes, the
 * visibility marks, the number after a name, faint lines) and how to move
 * around. What each relation kind's line means is told where the kinds are
 * chosen, in the FilterPanel.
 */
export class Legend extends Component {
  /**
   * Draw the help. It does not change, so it is drawn once.
   */
  render() {
    Dom.clear(this.root);
    const row = (swatch, text) => Dom.el('li', {}, swatch, Dom.el('span', { text }));
    const text = (t) => Dom.el('span', { class: 'swatch count', text: t });
    Dom.append(
      this.root,
      Dom.el('h4', { text: 'Boxes (UML)' }),
      Dom.el(
        'ul',
        { class: 'legend' },
        row(RelationSwatch.box('class'), 'Class: its name over a body. Closed, the body shows … when there is more inside; open, it lists the attributes, then the operations, as rows that lines attach to. «struct», «enumeration» and «template» say what kind of type it is.'),
        row(RelationSwatch.box('package'), 'Package: a namespace or module. Double-click goes round closed, namespaces only (with … at its foot) and everything inside.'),
        row(RelationSwatch.box('item'), 'A function or variable outside any class'),
        row(text('+ # -'), 'Public, protected, private. Underlined: static. Italics: abstract or pure virtual.'),
        row(text('(12)'), 'Entities inside that are not shown yet. Double-click a box to open it.'),
        row(
          Dom.el('span', { class: 'swatch' }, Dom.icon('inside')),
          'Inside view: the calls, reads and writes between a class’s members, which the picture leaves out, with findings beside it: unused members, methods that could be private, const or static, complex or untested methods, fields only constructors set, and members that fall into separate groups (tinted). Click the magnifier on the class, or right-click it. Its buttons choose the line kinds and add what the class inherits or what lies outside it. Double-click a method for its code.',
        ),
        row(
          Dom.el('span', { class: 'swatch' }, Dom.icon('code')),
          'Code: a function’s lines, or its control flow as a flowchart (switch with the buttons at the top). When the site has coverage, a button shows what the tests ran: how often each line ran, and on the flowchart steps tinted green, amber or red, decisions that saw only some outcomes, and ways never taken dashed red. Right-click the function, double-click it in the inside view, or use the link in Selected. Double-click a step of the flowchart for its code.',
        ),
      ),
      Dom.el('h4', { text: 'Lines' }),
      Dom.el(
        'ul',
        { class: 'legend' },
        row(
          Dom.el('span', { class: 'swatch' }, Dom.icon('filter')),
          'Each relation kind has its own colour and dashes. The filter button in the toolbar lists them: tick the kinds to draw, and hover one to see what it means.',
        ),
        row(Dom.el('span', { class: 'swatch line faint' }), 'Faint: not certain (through a template, a possible override, or a call that may change a field)'),
        row(text('hover'), 'Rest the pointer on a line to see what it says and where in the code it happens; click it for every place'),
        row(text('⟳ 2'), 'The status line counts the dependency cycles in the picture: boxes that depend on each other round in a circle. Click it to light each in turn.'),
        row(Dom.el('span', { class: 'swatch' }, Dom.icon('fan-in')), 'Glow, in the filters: boxes glow deeper the more depends on them (fan-in) or the more they depend on (fan-out)'),
        row(
          Dom.el('span', { class: 'swatch' }, Dom.icon('complexity')),
          'Or by what their functions are like: the most complex function in them, how many lines their functions have, and, with a coverage report, how many lines the tests never ran and how risky they are to change (complex code the tests do not run glows red)',
        ),
      ),
      Dom.el('h4', { text: 'Moving around' }),
      Dom.el(
        'ul',
        { class: 'legend' },
        row(text('drag'), 'Drag anywhere on the picture to move it'),
        row(text('pinch'), 'Pinch on a trackpad, or Ctrl+scroll, to zoom around the pointer'),
        row(text('back'), 'The browser’s Back and Forward (or Ctrl+Z and Ctrl+Shift+Z) step through the changes to the view'),
        row(text('scroll'), 'Set the mouse or trackpad switch in the toolbar: with a mouse the wheel zooms, with a trackpad two fingers move the picture. It sets itself the first time it can tell.'),
        row(text('keys'), 'With the picture focused: arrow keys move it, + and − zoom, 0 fits it. ? opens this help.'),
        row(Dom.el('span', { class: 'swatch' }, Dom.icon('bookmark')), 'Saved views: name the view on screen to come back to it. They stay in this browser; Share gives a link for others.'),
        row(Dom.el('span', { class: 'swatch' }, Dom.icon('export')), 'Save a picture of the whole view as a PNG'),
        row(text('impact'), 'Right-click a box, “What depends on this”: everything that uses it in any way, directly or through others, with the lines followed drawn'),
      ),
      Dom.el('h4', { text: 'Entity list' }),
      Dom.el(
        'ul',
        { class: 'legend' },
        row(Dom.el('span', { class: 'swatch' }, Dom.icon('eye')), 'Shown. Click to exclude it'),
        row(Dom.el('span', { class: 'swatch' }, Dom.icon('eye-off')), 'Excluded. Click to include it again; faint means something else hides it'),
        row(Dom.el('span', { class: 'swatch' }, Dom.icon('link')), 'Relations are overridden for this entity'),
        row(Dom.el('span', { class: 'swatch' }, Dom.icon('lock')), 'Member visibility is overridden for this entity'),
      ),
      Dom.el('h4', { text: 'Selecting' }),
      Dom.el(
        'ul',
        { class: 'legend' },
        row(Dom.el('span', { class: 'swatch count', text: '1' }), 'Click a box: it and all its lines light up'),
        row(Dom.el('span', { class: 'swatch count', text: '2+' }), 'Ctrl- or Shift-click more boxes: only what connects them lights up, through other boxes if need be'),
      ),
      Dom.el('p', {
        class: 'muted',
        text: 'Each relation kind has its own line. Click a line to see why it is drawn. A line between two closed boxes stands for the relations between what is inside them.',
      }),
    );
  }

  /**
   * The legend does not change with the state.
   */
  update() {}
}
