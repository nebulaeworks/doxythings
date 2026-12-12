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
      ),
      Dom.el('h4', { text: 'Lines' }),
      Dom.el(
        'ul',
        { class: 'legend' },
        row(
          Dom.el('span', { class: 'swatch' }, Dom.icon('filter')),
          'Each relation kind has its own colour and dashes. The filter button in the toolbar lists them: tick the kinds to draw, and hover one to see what it means.',
        ),
        row(Dom.el('span', { class: 'swatch line faint' }), 'Faint: not certain (through a template, or a possible override)'),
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
