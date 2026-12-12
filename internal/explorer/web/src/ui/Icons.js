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
    mouse: ['M8 1.5a4.5 4.5 0 014.5 4.5v4a4.5 4.5 0 01-9 0V6A4.5 4.5 0 018 1.5z', 'M8 4v2.5', 'M3.5 7h9'],
    list: ['M3 4h10', 'M3 8h10', 'M3 12h10'],
    package: ['M2 5.5V3h5v2.5', 'M2 5.5h12v7.5H2z'],
    relation: ['M4 8a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z', 'M4 8h9', 'M10 5l3 3-3 3'],
    trackpad: [
      'M3 2.5h10a1 1 0 011 1v9a1 1 0 01-1 1H3a1 1 0 01-1-1v-9a1 1 0 011-1z',
      'M2 10.5h12',
      'M8 10.5v3',
    ],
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
