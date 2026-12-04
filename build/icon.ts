/**
 * The site icon, `public/favicon.ico`, is copied to the root of the built site. GitHub Pages
 * serves the site under /experiences/, where a browser's default request for /favicon.ico
 * misses, so every page links the icon with a path relative to the page itself.
 */
export function iconHref(pagePath: string): string {
  const depth = pagePath.replace(/\\/g, '/').split('/').filter(Boolean).length - 1;
  return depth > 0 ? `${'../'.repeat(depth)}favicon.ico` : './favicon.ico';
}
