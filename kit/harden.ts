const SURFACE_STYLES: readonly (readonly [string, string])[] = [
  ['touch-action', 'none'],
  ['user-select', 'none'],
  ['-webkit-user-select', 'none'],
  ['-webkit-touch-callout', 'none'],
  ['-webkit-tap-highlight-color', 'transparent'],
];

const PAGE_STYLES: readonly (readonly [string, string])[] = [['overscroll-behavior', 'none']];

function applyStyles(
  element: HTMLElement,
  styles: readonly (readonly [string, string])[],
): () => void {
  const previous = styles.map(([name]) => element.style.getPropertyValue(name));
  for (const [name, value] of styles) element.style.setProperty(name, value);
  return () => {
    styles.forEach(([name], index) => {
      element.style.setProperty(name, previous[index] ?? '');
    });
  };
}

function preventDefault(event: Event): void {
  event.preventDefault();
}

/**
 * Stops the browser from scrolling, zooming, selecting or opening a context menu in
 * response to touches on `surface`. Returns a function that undoes every change.
 *
 * Operating-system edge gestures (back swipe, home bar) cannot be blocked from a page;
 * keep controls clear of the screen edges.
 */
export function harden(surface: HTMLElement, doc: Document = document): () => void {
  const restore = [
    applyStyles(surface, SURFACE_STYLES),
    applyStyles(doc.documentElement, PAGE_STYLES),
    applyStyles(doc.body, PAGE_STYLES),
  ];
  surface.addEventListener('contextmenu', preventDefault);
  // Non-standard Safari events that drive page pinch-zoom.
  doc.addEventListener('gesturestart', preventDefault);
  doc.addEventListener('gesturechange', preventDefault);
  return () => {
    for (const undo of restore) undo();
    surface.removeEventListener('contextmenu', preventDefault);
    doc.removeEventListener('gesturestart', preventDefault);
    doc.removeEventListener('gesturechange', preventDefault);
  };
}
