import { Component } from './Component.js';
import { Dom } from './Dom.js';

/**
 * Explains what the picture's marks mean: the colours of boxes and lines,
 * the number after a name, the double border and the dashed lines.
 */
export class Legend extends Component {
  /**
   * Draw the legend. It depends on the graph only, so it is drawn once.
   */
  render() {
    Dom.clear(this.root);
    const graph = this.store.graph;
    const categories = [
      ...new Set([...new Set(graph.relations.map((r) => r.kind))].map((k) => graph.relationCategory(k))),
    ];
    const row = (swatch, text) =>
      Dom.el('li', {}, swatch, Dom.el('span', { text }));
    const box = (cls) => Dom.el('span', { class: `swatch box ${cls}` });
    const line = (cls) => Dom.el('span', { class: `swatch line ${cls}` });
    Dom.append(
      this.root,
      Dom.el('h4', { text: 'Boxes' }),
      Dom.el(
        'ul',
        { class: 'legend' },
        row(box('scope'), 'Namespace or module'),
        row(box('type'), 'Class, struct or other type'),
        row(box('callable'), 'Function or method'),
        row(box('variable'), 'Variable or field'),
        row(Dom.el('span', { class: 'swatch count', text: '(12)' }), 'Entities inside that are not shown yet'),
        row(box('hidden'), 'Double border: it has hidden contents. Double-click to open it.'),
      ),
      Dom.el('h4', { text: 'Lines' }),
      Dom.el(
        'ul',
        { class: 'legend' },
        ...categories.map((c) => row(line(c), `${c}; the arrow points at what is used`)),
        row(line('dashed'), 'Dashed: not certain (through a template, or a possible override)'),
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
        text: 'Click a line to see why it is drawn. A line between two open boxes stands for a relation between members inside them.',
      }),
    );
  }

  /**
   * The legend does not change with the state.
   */
  update() {}
}
