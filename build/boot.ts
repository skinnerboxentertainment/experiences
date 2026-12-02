/**
 * Markup injected at the top of every experience page at build time. It is plain HTML,
 * CSS and a few lines of script, so it shows before the engine has downloaded:
 *
 * - a loading screen with the page title, removed when the engine dispatches `xp:ready`
 *   after its first frame, and a "still loading" note if that takes over 8 seconds;
 * - an error screen for the first uncaught error, with Reload and Keep playing.
 */

const BOOT_STYLE = `
.xp-boot { position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 18px; background: #101418; color: #dfe7ef;
  font: 16px/1.4 system-ui, sans-serif; transition: opacity 0.3s; }
.xp-boot-title { font-size: 24px; font-weight: 700; text-align: center; padding: 0 24px; }
.xp-boot-spin { width: 36px; height: 36px; border-radius: 50%; border: 3px solid rgba(255, 255, 255, 0.2);
  border-top-color: #4cc2ff; animation: xp-spin 0.8s linear infinite; }
.xp-boot-slow { color: #9aa9b8; font-size: 14px; visibility: hidden; }
@keyframes xp-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { .xp-boot-spin { animation-duration: 2.4s; } }
.xp-error { position: fixed; inset: 0; z-index: 30; display: flex; align-items: center; justify-content: center;
  background: rgba(10, 13, 18, 0.9); color: #dfe7ef; font: 16px/1.4 system-ui, sans-serif; }
.xp-error-card { max-width: min(420px, calc(100% - 48px)); display: flex; flex-direction: column; gap: 12px;
  align-items: center; text-align: center; }
.xp-error-card strong { font-size: 22px; }
.xp-error-card code { max-width: 100%; overflow-wrap: anywhere; color: #ff9aa8; font-size: 13px; }
.xp-error-card button { min-height: 48px; min-width: 180px; border-radius: 10px; font: inherit; font-weight: 600;
  color: inherit; border: 1px solid rgba(255, 255, 255, 0.3); background: rgba(40, 50, 62, 0.92); }
.xp-error-card button.xp-error-reload { border-color: #4cc2ff; }
`;

// ES5-style on purpose: it must run even on browsers too old for the engine, to show a message.
const BOOT_SCRIPT = `
(function () {
  var slow = setTimeout(function () {
    var note = document.querySelector('.xp-boot-slow');
    if (note) note.style.visibility = 'visible';
  }, 8000);
  document.addEventListener('xp:ready', function () {
    clearTimeout(slow);
    var boot = document.querySelector('.xp-boot');
    if (!boot) return;
    boot.style.opacity = '0';
    setTimeout(function () { boot.remove(); }, 300);
  });
  var shown = false;
  function fail(message) {
    if (shown) return;
    shown = true;
    var overlay = document.createElement('div');
    overlay.className = 'xp-error';
    overlay.setAttribute('role', 'alertdialog');
    var card = document.createElement('div');
    card.className = 'xp-error-card';
    var title = document.createElement('strong');
    title.textContent = 'Something went wrong';
    var detail = document.createElement('code');
    detail.textContent = String(message || 'Unknown error').slice(0, 300);
    var reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'xp-error-reload';
    reload.textContent = 'Reload';
    reload.onclick = function () { location.reload(); };
    var dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = 'Keep playing';
    dismiss.onclick = function () { overlay.remove(); };
    card.appendChild(title);
    card.appendChild(detail);
    card.appendChild(reload);
    card.appendChild(dismiss);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }
  window.addEventListener('error', function (event) {
    fail(event.error && event.error.message ? event.error.message : event.message);
  });
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    fail(reason && reason.message ? reason.message : reason);
  });
})();
`;

/** The page's `<title>` text, already HTML-escaped as it appears in the source. */
function titleOf(html: string): string {
  return /<title>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() ?? '';
}

/** Inserts the loading and error screens right after `<body>`. Returns `html` unchanged if already present. */
export function injectBoot(html: string): string {
  if (html.includes('class="xp-boot"')) return html;
  const body = /<body[^>]*>/i.exec(html);
  if (!body) throw new Error('injectBoot: page has no <body> tag');
  const markup =
    `<style>${BOOT_STYLE}</style>` +
    `<div class="xp-boot" role="status" aria-live="polite">` +
    `<div class="xp-boot-title">${titleOf(html)}</div>` +
    `<div class="xp-boot-spin"></div>` +
    `<div class="xp-boot-slow">Still loading. Check your connection.</div>` +
    `</div>` +
    `<script>${BOOT_SCRIPT}</script>`;
  const at = body.index + body[0].length;
  return html.slice(0, at) + markup + html.slice(at);
}
