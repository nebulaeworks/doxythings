/**
 * The small line icons the interface uses, as SVG path data on a 16 by 16
 * grid, drawn with the text colour so they follow the theme.
 */
export class Icons {
  /** The path data of each icon, as strokes. @type {Object<string, string[]>} */
  static PATHS = Object.freeze({
    eye: ['M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z', 'M8 6a2 2 0 100 4 2 2 0 000-4z'],
    'eye-off': [
      'M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z',
      'M8 6a2 2 0 100 4 2 2 0 000-4z',
      'M2.5 2.5l11 11',
    ],
    link: [
      'M6.5 9.5l3-3',
      'M5 8L3.6 9.4a2.4 2.4 0 003.4 3.4L8.4 11.4',
      'M11 8l1.4-1.4A2.4 2.4 0 009 3.2L7.6 4.6',
    ],
    lock: ['M3.5 7h9v6.5h-9z', 'M5.5 7V5a2.5 2.5 0 015 0v2'],
  });

  /**
   * The names of the icons.
   *
   * @return {string[]} The names.
   */
  static get names() {
    return Object.keys(Icons.PATHS);
  }
}
