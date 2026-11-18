import { Icons } from './Icons.js';

/**
 * Small helpers for building DOM elements without a framework.
 */
export class Dom {
  /**
   * Create an element.
   *
   * @param {string} tag The tag name.
   * @param {Object<string, *>} [props] Properties: "class" sets the class
   * name, "text" the text, "on" an object of event handlers, "data" an
   * object of data attributes, "attrs" an object of attributes; anything
   * else is set as a property.
   * @param {...(Node|string|null)} children The children to append; strings
   * become text and null is skipped.
   * @return {HTMLElement} The element.
   */
  static el(tag, props = {}, ...children) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') element.className = value;
      else if (key === 'text') element.textContent = value;
      else if (key === 'on')
        for (const [name, fn] of Object.entries(value)) element.addEventListener(name, fn);
      else if (key === 'data') Object.assign(element.dataset, value);
      else if (key === 'attrs')
        for (const [name, v] of Object.entries(value)) element.setAttribute(name, v);
      else element[key] = value;
    }
    for (const child of children) {
      if (child !== null && child !== undefined) element.append(child);
    }
    return element;
  }

  /**
   * Make an icon: a small line drawing that takes the text colour.
   *
   * @param {string} name An icon name from Icons.
   * @return {SVGElement} The icon, hidden from screen readers; put a label on
   * the control that holds it.
   */
  static icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of Icons.PATHS[name]) {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  }

  /**
   * Append children to an element, skipping null and undefined (which the
   * browser's own append would turn into the text "null").
   *
   * @param {Element} parent The element to append to.
   * @param {...(Node|string|null|undefined)} children The children to append.
   */
  static append(parent, ...children) {
    for (const child of children) {
      if (child !== null && child !== undefined) parent.append(child);
    }
  }

  /**
   * Remove everything inside an element.
   *
   * @param {Element} element The element.
   */
  static clear(element) {
    element.replaceChildren();
  }
}
