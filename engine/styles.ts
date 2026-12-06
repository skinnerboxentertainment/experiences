const STYLE_ID = 'xp-styles';

const CSS = `
html, body { margin: 0; height: 100%; overflow: hidden; background: #101418; }
.xp-stage { position: fixed; inset: 0; height: 100dvh; overflow: hidden;
  color: #dfe7ef; font: 14px/1.4 system-ui, sans-serif; }
.xp-canvas { display: block; width: 100%; height: 100%; }
.xp-layer, .xp-hud { position: absolute; inset: 0; pointer-events: none; }
.xp-hud { display: flex; flex-direction: column; align-items: center; box-sizing: border-box;
  padding: calc(8px + env(safe-area-inset-top)) calc(8px + env(safe-area-inset-right))
    calc(8px + env(safe-area-inset-bottom)) calc(8px + env(safe-area-inset-left)); }
.xp-top { align-self: stretch; display: flex; justify-content: space-between; align-items: flex-start;
  gap: 8px; padding-right: 52px; }
.xp-stats { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; }
.xp-top-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; pointer-events: auto; }
.xp-top-actions:empty { display: none; }
.xp-stat { display: flex; flex-direction: column; min-width: 72px; padding: 6px 10px;
  border-radius: 10px; background: rgba(16, 20, 24, 0.7); }
.xp-stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #9aa9b8; }
.xp-stat-value { font-size: 18px; font-variant-numeric: tabular-nums; }
.xp-stat-meter { min-width: 104px; }
.xp-meter { display: block; height: 5px; margin-top: 4px; border-radius: 3px; overflow: hidden;
  background: rgba(255, 255, 255, 0.15); }
.xp-meter-fill { display: block; height: 100%; background: #b38cff; transform: scaleX(0);
  transform-origin: left; transition: transform 0.15s linear; }
.xp-banners { position: absolute; left: 0; right: 0; top: 20%; display: flex; justify-content: center;
  pointer-events: none; }
.xp-banner { font-weight: 800; letter-spacing: 0.04em; text-align: center; padding: 0 16px;
  text-shadow: 0 0 4px rgba(0, 0, 0, 0.95), 0 2px 12px rgba(0, 0, 0, 0.8);
  animation: xp-banner 1.4s ease-out forwards; }
@keyframes xp-banner { 0% { opacity: 0; transform: scale(1.5); } 10% { opacity: 1; transform: scale(1); }
  75% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(-12px); } }
@media (prefers-reduced-motion: reduce) { .xp-banner { animation-name: xp-banner-calm; } }
@keyframes xp-banner-calm { 0%, 80% { opacity: 1; } 100% { opacity: 0; } }
.xp-tip { position: absolute; left: 50%; bottom: calc(76px + env(safe-area-inset-bottom));
  transform: translateX(-50%); width: max-content; max-width: min(360px, calc(100% - 48px));
  padding: 10px 16px; border-radius: 12px; border: 1px solid rgba(76, 194, 255, 0.5);
  background: rgba(16, 20, 24, 0.88); font-size: 15px; text-align: center; pointer-events: none; }
.xp-tip[hidden] { display: none; }
.xp-timing { position: absolute; left: 50%; top: calc(76px + env(safe-area-inset-top));
  transform: translateX(-50%); width: min(280px, 70%); height: 16px; border-radius: 8px;
  background: rgba(16, 20, 24, 0.7); pointer-events: none; }
.xp-timing[hidden] { display: none; }
.xp-timing-window { position: absolute; top: 0; bottom: 0; background: rgba(255, 224, 102, 0.25); }
.xp-timing-beat { position: absolute; left: 50%; top: -2px; bottom: -2px; width: 2px; margin-left: -1px;
  background: #ffe066; }
.xp-timing-label { position: absolute; top: 18px; left: 0; font-size: 10px; color: #9aa9b8; }
.xp-timing-late { left: auto; right: 0; }
.xp-timing-mark { position: absolute; top: 2px; bottom: 2px; width: 3px; margin-left: -1.5px;
  border-radius: 2px; animation: xp-timing-fade 4s linear forwards; }
@keyframes xp-timing-fade { 0% { opacity: 1; } 60% { opacity: 0.8; } 100% { opacity: 0; } }
.xp-toasts { display: flex; flex-direction: column; align-items: center; gap: 6px; margin-top: 8px; }
.xp-toast { padding: 6px 14px; border-radius: 16px; background: rgba(16, 20, 24, 0.85); }
.xp-bar { margin-top: auto; display: flex; flex-wrap: wrap; justify-content: center; gap: 8px;
  pointer-events: auto; }
.xp-bar:empty { display: none; }
.xp-button { min-height: 44px; padding: 0 18px; border-radius: 10px; color: inherit; font: inherit;
  font-weight: 600; border: 1px solid rgba(255, 255, 255, 0.3); background: rgba(40, 50, 62, 0.92);
  touch-action: manipulation; }
.xp-button:disabled { opacity: 0.45; }
.xp-button[aria-expanded="true"] { border-color: #4cc2ff; }
.xp-sheet { position: absolute; left: 8px; right: 8px; max-width: 520px; margin: 0 auto;
  bottom: calc(64px + env(safe-area-inset-bottom)); max-height: 50%; overflow-y: auto;
  box-sizing: border-box; padding: 12px; border-radius: 12px; pointer-events: auto;
  border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(16, 20, 24, 0.94); }
.xp-sheet[hidden] { display: none; }
.xp-sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.xp-sheet-title { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; font-size: 16px; }
.xp-sheet-close { min-width: 44px; padding: 0; }
.xp-item { display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 8px 0; border-top: 1px solid rgba(255, 255, 255, 0.08); }
.xp-item-text { display: flex; flex-direction: column; min-width: 0; }
.xp-item-detail { color: #9aa9b8; }
.xp-popups { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.xp-popup { position: absolute; left: 0; top: 0; font-weight: 800; white-space: nowrap;
  text-shadow: 0 0 3px rgba(0, 0, 0, 0.9), 0 2px 8px rgba(0, 0, 0, 0.7); will-change: transform, opacity; }
.xp-flow { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  background: rgba(10, 13, 18, 0.55); pointer-events: auto; }
.xp-flow[hidden] { display: none; }
.xp-flow-card { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 24px;
  max-width: min(420px, calc(100% - 48px)); text-align: center;
  border-radius: 16px; background: rgba(10, 13, 18, 0.82); }
.xp-flow-title { margin: 0; font-size: clamp(28px, 8vw, 44px); line-height: 1.1; }
.xp-flow-lines { margin: 0; white-space: pre-line; color: #c3cfdb; font-size: 16px; }
.xp-flow-lines:empty { display: none; }
.xp-flow-version { margin: 0; color: #7f8b99; font-size: 12px; }
.xp-flow-version:empty { display: none; }
.xp-flow-button { min-height: 56px; min-width: 200px; font-size: 18px; border-color: #4cc2ff; }
.xp-hints { position: absolute; left: 50%; top: 76%; transform: translate(-50%, -50%);
  display: flex; flex-direction: column; gap: 4px; padding: 12px 18px; border-radius: 12px;
  background: rgba(16, 20, 24, 0.78); font-size: 15px; text-align: center; pointer-events: none;
  max-width: calc(100% - 48px); }
.xp-hints[hidden] { display: none; }
.xp-hint-ring { position: absolute; left: 0; top: 0; width: 120px; height: 120px; border-radius: 50%;
  border: 2px dashed rgba(255, 255, 255, 0.45); display: flex; align-items: center; justify-content: center;
  font-weight: 600; color: rgba(255, 255, 255, 0.8); pointer-events: none; }
.xp-gear { position: absolute; top: calc(8px + env(safe-area-inset-top));
  right: calc(8px + env(safe-area-inset-right)); width: 44px; height: 44px; border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.3); background: rgba(40, 50, 62, 0.8); color: inherit;
  font-size: 20px; touch-action: manipulation; }
`;

/** Adds the engine's stylesheet to the page once. */
export function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.append(style);
}
