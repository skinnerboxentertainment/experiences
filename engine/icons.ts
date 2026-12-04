const SVG = 'http://www.w3.org/2000/svg';

/**
 * A tuning fork, drawn in the current text colour: the icon for tuning and other settings
 * sheets. Built as an element so it scales and recolours with the text beside it.
 */
export function tuningForkIcon(size = 20): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'xp-icon');
  for (const [key, value] of Object.entries({
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  })) {
    svg.setAttribute(key, value);
  }
  // Two prongs joined in a U, then the handle.
  for (const d of ['M8 2v7a4 4 0 0 0 8 0V2', 'M12 13v9']) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
