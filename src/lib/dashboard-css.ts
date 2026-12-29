/**
 * Self-contained stylesheet embedded in the /admin dashboard HTML.
 * Tokens follow the site's "Copper Cathedral" palette (DESIGN.md): warm
 * near-black void, bone text, copper/ember accent, Fraunces + Hanken Grotesk +
 * JetBrains Mono.
 */
export const ADMIN_CSS = `
:root {
  --admin-bg: #0b0907;
  --admin-surface: #141110;
  --admin-text: #f2eae0;
  --admin-muted: #9a8f84;
  --admin-border: #2a221d;
  --admin-border-strong: #3b2f26;
  --admin-track: #1c1815;
  --admin-accent: #b87333;
  --admin-accent-strong: #d18f4e;
  --admin-on-accent: #0b0907;
  --admin-accent-soft: #2a1d12;
  --admin-accent-border: #7a4c22;
  --admin-radius-sm: 2px;
  --admin-radius-md: 4px;
  --admin-radius-lg: 6px;
  --admin-space-1: 4px;
  --admin-space-2: 8px;
  --admin-space-3: 12px;
  --admin-space-4: 16px;
  --admin-space-5: 20px;
  --admin-space-6: 28px;
  --admin-leading: 20px;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: "Hanken Grotesk Variable", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 15px;
  line-height: 1.6;
  background: var(--admin-bg);
  color: var(--admin-text);
}
a { color: var(--admin-accent-strong); }
.tabular-nums { font-variant-numeric: tabular-nums; }
.admin-body { background: var(--admin-bg); }
.admin-wrap { max-width: 1200px; margin: 0 auto; padding: 28px 20px 40px; }
.admin-header {
  display: flex; align-items: flex-start; justify-content: space-between;
  flex-wrap: wrap; gap: var(--admin-space-4); margin-bottom: var(--admin-leading);
}
.admin-title { font-family: "Fraunces Variable", Georgia, serif; font-weight: 400; font-size: 26px; letter-spacing: -0.01em; margin: 0; }
.admin-env-pill {
  display: inline-block; vertical-align: middle; margin-left: var(--admin-space-2);
  font-family: "JetBrains Mono", ui-monospace, monospace;
  font-size: 10px; font-weight: 500; text-transform: uppercase; letter-spacing: 0.16em;
  padding: 3px 8px; border-radius: var(--admin-radius-sm);
  background: var(--admin-accent-soft); color: var(--admin-accent-strong); border: 1px solid var(--admin-accent-border);
}
.admin-subtitle { font-size: 13px; margin: 4px 0 0; color: var(--admin-muted); }
.admin-header-actions { display: flex; flex-direction: column; align-items: flex-end; gap: var(--admin-space-2); }
.admin-presets { display: flex; flex-wrap: wrap; align-items: center; gap: var(--admin-space-2); }
.admin-preset {
  padding: 6px 12px; font-size: 13px; font-weight: 600; border-radius: var(--admin-radius-md);
  border: 1px solid var(--admin-border-strong); background: var(--admin-surface);
  color: var(--admin-text); text-decoration: none; transition: border-color 140ms ease;
}
.admin-preset:hover { border-color: var(--admin-muted); color: var(--admin-text); }
.admin-preset-active, .admin-preset-active:hover {
  background: var(--admin-accent); border-color: var(--admin-accent); color: var(--admin-on-accent);
}
.admin-custom-range {
  display: flex; align-items: center; gap: 6px; padding: 5px 10px;
  border: 1px solid var(--admin-border-strong); border-radius: var(--admin-radius-md);
  background: var(--admin-surface); font-size: 13px;
}
.admin-custom-range-active { border-color: var(--admin-accent); background: var(--admin-accent-soft); }
.admin-custom-label { font-weight: 600; color: var(--admin-muted); }
.admin-custom-range input[type='date'] { font: inherit; font-size: 13px; border: 0; background: transparent; color: var(--admin-text); color-scheme: dark; }
.admin-custom-range button {
  font: inherit; font-size: 13px; font-weight: 600; padding: 3px 10px; border: 0;
  border-radius: var(--admin-radius-sm); background: var(--admin-accent); color: var(--admin-on-accent); cursor: pointer;
}
.admin-custom-range button:hover { background: var(--admin-accent-strong); }
.admin-signout { font-size: 13px; color: var(--admin-muted); text-decoration: none; }
.admin-signout:hover { color: var(--admin-text); text-decoration: underline; }
.admin-warning {
  background: var(--admin-accent-soft); border: 1px solid var(--admin-accent-border); color: var(--admin-accent-strong);
  border-radius: var(--admin-radius-md); padding: var(--admin-space-3) var(--admin-space-4); font-size: 13.5px;
  margin-bottom: var(--admin-leading);
}
.admin-metrics { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: var(--admin-space-4); margin-bottom: var(--admin-leading); }
.admin-card {
  background: var(--admin-surface); border: 1px solid var(--admin-border);
  border-radius: var(--admin-radius-lg); padding: var(--admin-space-5); margin-bottom: var(--admin-leading);
}
.admin-metrics .admin-card { margin-bottom: 0; }
.admin-metric-label { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 10px; font-weight: 500; text-transform: uppercase; letter-spacing: 0.14em; color: var(--admin-muted); margin: 0 0 6px; }
.admin-metric-value { font-family: "Fraunces Variable", Georgia, serif; font-size: 28px; font-weight: 400; margin: 0; font-variant-numeric: tabular-nums; color: var(--admin-text); }
.admin-metric-sub { font-size: 12.5px; color: var(--admin-muted); margin: 4px 0 0; }
.admin-section-title { font-family: "Fraunces Variable", Georgia, serif; font-size: 18px; font-weight: 400; margin: 0 0 var(--admin-space-2); }
.admin-section-sub { font-family: "Hanken Grotesk Variable", ui-sans-serif, system-ui, sans-serif; font-size: 13px; font-weight: 400; color: var(--admin-muted); }
.admin-section-desc { font-size: 13px; color: var(--admin-muted); margin: 0 0 var(--admin-space-3); }
.admin-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--admin-space-4); }
.admin-grid-2 .admin-card, .admin-grid-4 .admin-card { margin-bottom: var(--admin-leading); }
.admin-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--admin-space-4); }
@media (max-width: 900px) { .admin-grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 1000px) { .admin-metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 640px) { .admin-grid-2, .admin-grid-4, .admin-metrics { grid-template-columns: 1fr; } }
.admin-empty { font-size: 13px; color: var(--admin-muted); }
.admin-footnote { font-size: 12.5px; color: var(--admin-muted); }

.admin-barchart { display: flex; flex-direction: column; gap: var(--admin-space-2); }
.admin-bar-row { display: flex; align-items: center; gap: var(--admin-space-3); font-size: 13px; }
.admin-bar-label { width: 140px; flex-shrink: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--admin-text); }
.admin-bar-track { flex: 1; height: 18px; background: var(--admin-track); border-radius: var(--admin-radius-sm); overflow: hidden; }
.admin-bar-fill { height: 100%; background: var(--admin-accent); border-radius: var(--admin-radius-sm); }
.admin-bar-count { width: 90px; flex-shrink: 0; text-align: right; font-size: 12.5px; color: var(--admin-muted); }
.admin-grid-4 .admin-bar-label { width: 72px; }
.admin-grid-4 .admin-bar-count { width: 64px; font-size: 12px; }

.admin-daychart { padding-bottom: var(--admin-space-6); }
.admin-daychart-plot { position: relative; padding-left: 46px; }
.admin-daychart-ylabel {
  position: absolute; left: 0; top: 50%; transform: rotate(-90deg) translate(50%, 0); transform-origin: left center;
  font-family: "JetBrains Mono", ui-monospace, monospace;
  font-size: 9px; letter-spacing: 0.14em; text-transform: uppercase; white-space: nowrap;
  color: var(--admin-muted);
}
.admin-daychart-yaxis { position: absolute; left: 16px; top: 0; height: 176px; width: 26px; }
.admin-daychart-tick {
  position: absolute; right: 0; transform: translateY(-50%); font-size: 10px; font-variant-numeric: tabular-nums;
  color: var(--admin-muted);
}
.admin-daychart-grid { position: absolute; left: 46px; right: 0; top: 0; height: 176px; pointer-events: none; }
.admin-daychart-grid span { position: absolute; left: 0; right: 0; border-top: 1px solid var(--admin-border); }
.admin-daychart-area { position: relative; height: 176px; }
.admin-daychart-svg { width: 100%; height: 176px; overflow: visible; display: block; }
.admin-daychart-labels { position: relative; height: 16px; padding-left: 46px; }
.admin-daychart-labels span { position: absolute; transform: translateX(-50%); font-size: 10px; color: var(--admin-muted); white-space: nowrap; }
.admin-daychart-hit { position: absolute; top: 0; bottom: 0; }
.admin-daychart-hit::before {
  content: ''; position: absolute; left: 50%; top: var(--y);
  width: 7px; height: 7px; margin: -4px 0 0 -4px; border-radius: 50%;
  background: var(--admin-accent-strong); box-shadow: 0 0 0 2px var(--admin-surface);
  opacity: 0; transition: opacity 90ms ease;
}
.admin-daychart-hit::after {
  content: attr(data-label); position: absolute; left: 50%; top: var(--y);
  transform: translate(-50%, calc(-100% - 10px));
  padding: 4px 8px; border-radius: var(--admin-radius-sm); white-space: nowrap;
  background: var(--admin-text); color: var(--admin-bg); font-size: 11px; line-height: 1.3;
  opacity: 0; pointer-events: none; transition: opacity 90ms ease;
}
.admin-daychart-hit.is-start::after { left: 0; transform: translate(0, calc(-100% - 10px)); }
.admin-daychart-hit.is-end::after { left: 100%; transform: translate(-100%, calc(-100% - 10px)); }
.admin-daychart-hit:hover::before, .admin-daychart-hit:hover::after { opacity: 1; }
.admin-daychart-bars { display: flex; align-items: flex-end; gap: 2px; height: 176px; }
.admin-daybar { position: relative; flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; }
.admin-daybar-fill { width: 100%; background: var(--admin-accent); border-radius: var(--admin-radius-sm) var(--admin-radius-sm) 0 0; min-height: 0; }
.admin-daybar-count { font-size: 9px; color: var(--admin-muted); margin-bottom: 2px; }
.admin-daybar-label { position: absolute; top: 100%; margin-top: 4px; font-size: 9px; color: var(--admin-muted); white-space: nowrap; transform: rotate(45deg); transform-origin: top left; }
`;
