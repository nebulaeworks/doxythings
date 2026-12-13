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
    filter: ['M2 3h12l-4.5 5.5V13l-3-1.5v-3z'],
    home: ['M2 8l6-5.5L14 8', 'M4 6.5v7h8v-7'],
    share: [
      'M14 3.5a2 2 0 11-4 0 2 2 0 014 0z',
      'M6 8a2 2 0 11-4 0 2 2 0 014 0z',
      'M14 12.5a2 2 0 11-4 0 2 2 0 014 0z',
      'M5.8 7l4.4-2.5',
      'M5.8 9l4.4 2.5',
    ],
    neighbours: ['M5.5 5.5h5v5h-5z', 'M1 8h4.5', 'M10.5 8H15', 'M3.5 6.5L5 8l-1.5 1.5', 'M13 6.5L14.5 8 13 9.5'],
    export: ['M8 2v8', 'M4.5 6.5L8 10l3.5-3.5', 'M2.5 13.5h11'],
    bookmark: ['M4 2h8v12l-4-3-4 3z'],
    'heat-none': ['M8 2a6 6 0 110 12A6 6 0 018 2z', 'M3.8 12.2l8.4-8.4'],
    'fan-in': ['M1.5 3l5 5', 'M1.5 13l5-5', 'M1.5 8H7', 'M10 8a2 2 0 104 0 2 2 0 00-4 0z'],
    'fan-out': ['M2 8a2 2 0 104 0 2 2 0 00-4 0z', 'M9 8l5-5', 'M9 8l5 5', 'M9 8h5.5'],
    complexity: ['M4 1.5v13', 'M4 5c5 0 8 1.5 8 5v4.5', 'M4 9c2.5 0 4 .7 4 2.5v3'],
    size: ['M2 3.5h12', 'M2 6.5h12', 'M2 9.5h12', 'M2 12.5h7'],
    untested: ['M2.5 2.5h11v11h-11z', 'M5.5 5.5l5 5', 'M10.5 5.5l-5 5'],
    risk: ['M8 1.8l6.5 11.7h-13z', 'M8 6v3.6', 'M8 11.4v.4'],
    code: ['M5.5 4L1.5 8l4 4', 'M10.5 4l4 4-4 4', 'M9.2 2.5l-2.4 11'],
    flowchart: ['M5.5 1.5h5v3h-5z', 'M8 4.5v2.5', 'M8 7l3.5 2.5L8 12 4.5 9.5z', 'M8 12v2.5'],
    fold: ['M2 2l4 4', 'M6 2.8V6H2.8', 'M14 2l-4 4', 'M10 2.8V6h3.2', 'M2 14l4-4', 'M2.8 10H6v3.2', 'M14 14l-4-4', 'M13.2 10H10v3.2'],
    unfold: ['M6 6L2 2', 'M2 5.2V2h3.2', 'M10 6l4-4', 'M10.8 2H14v3.2', 'M6 10l-4 4', 'M2 10.8V14h3.2', 'M10 10l4 4', 'M14 10.8V14h-3.2'],
    target: ['M8 1.5a6.5 6.5 0 110 13 6.5 6.5 0 010-13z', 'M8 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7z', 'M8 7.3a.7.7 0 110 1.4.7.7 0 010-1.4z'],
    close: ['M4 4l8 8', 'M12 4l-8 8'],
    back: ['M13.5 8h-11', 'M6.5 4L2.5 8l4 4'],
    inside: ['M6.5 2.5a4 4 0 110 8 4 4 0 010-8z', 'M9.5 9.5l4 4'],
    inherited: ['M8 2.5l4 5H4z', 'M8 7.5v6', 'M4.5 13.5h7'],
    fit: ['M2 5.5V2h3.5', 'M10.5 2H14v3.5', 'M14 10.5V14h-3.5', 'M5.5 14H2v-3.5'],
    relayout: ['M13.5 8a5.5 5.5 0 01-9.6 3.7', 'M2.5 8a5.5 5.5 0 019.6-3.7', 'M12.5 1.5v3h-3', 'M3.5 14.5v-3h3'],
    help: ['M8 1.5a6.5 6.5 0 110 13 6.5 6.5 0 010-13z', 'M6.2 6.2a1.8 1.8 0 113 1.3C8.5 8 8 8.3 8 9.3', 'M8 11.6v.2'],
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
   * An icon as an SVG image in a data URL, for drawings that cannot hold
   * elements, such as a flowchart's boxes.
   *
   * @param {string} name The icon's name.
   * @param {string} colour The colour to draw it in, as CSS.
   * @return {string} The data URL.
   */
  static dataUri(name, colour) {
    const paths = (Icons.PATHS[name] ?? []).map((d) => `<path d="${d}"/>`).join('');
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="${colour}" ` +
      `stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }

  /**
   * The names of the icons.
   *
   * @return {string[]} The names.
   */
  static get names() {
    return Object.keys(Icons.PATHS);
  }
}
