import { Dom } from './Dom.js';

/**
 * A row of icon buttons of which one is pressed, like a segmented slider:
 * the mouse or trackpad switch, or how to group a list. Each choice has a
 * label, shown as a tooltip and read by screen readers.
 */
export class IconSwitch {
  /** The switch. @type {HTMLElement} */
  element;

  /** The buttons, one per choice. @type {HTMLButtonElement[]} */
  #buttons;

  /**
   * Create a switch.
   *
   * @param {string} label What the switch chooses, for screen readers.
   * @param {Array<{id: string, label: string, icon: string}>} choices The
   * choices, each with an icon name from Icons.
   * @param {string} current The choice pressed at first.
   * @param {function(string): void} onChoose Called with the choice clicked.
   */
  constructor(label, choices, current, onChoose) {
    this.#buttons = choices.map(({ id, label: text, icon }) =>
      Dom.el(
        'button',
        {
          class: 'icon-choice',
          data: { choice: id },
          attrs: { type: 'button', role: 'radio', 'aria-label': text, title: text },
          on: {
            click: (e) => {
              // A switch can sit in a heading that folds its section; clicking it must not fold.
              e.preventDefault();
              e.stopPropagation();
              this.show(id);
              onChoose(id);
            },
          },
        },
        Dom.icon(icon),
      ),
    );
    this.element = Dom.el('div', { class: 'icon-switch', attrs: { role: 'radiogroup', 'aria-label': label } }, ...this.#buttons);
    this.show(current);
  }

  /**
   * Press the button of a choice.
   *
   * @param {string} id The choice.
   */
  show(id) {
    for (const b of this.#buttons) b.setAttribute('aria-checked', String(b.dataset.choice === id));
  }
}
