// Render the real WT_CORE + WT_UI output into one standalone HTML page so the
// ring geometry, presets and chip can be looked at instead of imagined.
//   node scripts/preview.mjs && open preview.html
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import CORE from '../src/core.js';
import UI from '../src/ui.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/* ---- tiny JSX-tree serialiser (the components are plain functions) ---- */
const camel = (k) => k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
const css = (style) =>
  style && typeof style === 'object'
    ? Object.entries(style)
        .filter(([, v]) => v != null && v !== '')
        .map(([k, v]) => `${camel(k)}:${v}`)
        .join(';')
    : '';

function render(node) {
  if (node == null || node === false || node === true) return '';
  if (Array.isArray(node)) return node.map(render).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node).replace(/</g, '&lt;');
  if (typeof node.type === 'function') return render(node.type(node.props || {}));
  const props = node.props || {};
  const attrs = [];
  if (props.className) attrs.push(`class="${props.className}"`);
  if (props.style) attrs.push(`style="${css(props.style)}"`);
  if (props.title) attrs.push(`title="${String(props.title).replace(/"/g, '&quot;')}"`);
  if (props['aria-label']) attrs.push(`aria-label="${String(props['aria-label']).replace(/"/g, '&quot;')}"`);
  const raw = props.dangerouslySetInnerHTML && props.dangerouslySetInnerHTML.__html;
  const inner = raw != null ? raw : render(props.children);
  return `<${node.type}${attrs.length ? ' ' + attrs.join(' ') : ''}>${inner}</${node.type}>`;
}

/* ---- stub deps the real UI factory needs ---- */
const jsxStub = (type, props) => ({ type, props: props || {} });
const mkAtom = (v) => ({ get: () => v, set: () => {}, subscribe: () => () => {} });
const ui = UI.create({
  jsx: jsxStub,
  atom: mkAtom,
  useValue: (a) => (a && a.get ? a.get() : undefined),
  useRef: (v) => ({ current: v }),
  useEffect: () => {},
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  CORE,
});

/* ---- rings: every preset across the depletion curve ---- */
const FRACTIONS = [1, 0.9, 0.749, 0.6, 0.499, 0.3, 0.249, 0.1, 0.02];
const PRESETS = ['solid', 'two', 'three', 'four'];

const ring = (preset, f) =>
  CORE.ringSvg({
    size: 62,
    stroke: 6,
    fraction: f,
    color: CORE.slotColor(CORE.PRESETS[preset].slots, f),
  });

const grid = PRESETS.map((preset) => {
  const cells = FRACTIONS.map((f) => {
    const colour = CORE.slotColor(CORE.PRESETS[preset].slots, f);
    return `<div class="cell"><div class="ring">${ring(preset, f)}</div>
      <div class="lab">${Math.round(f * 100)}%</div><div class="tok">${colour}</div></div>`;
  }).join('');
  return `<section><h2>preset <code>${preset}</code>${preset === CORE.DEFAULT_PRESET ? ' <span class="def">default</span>' : ''}</h2>
    <div class="row">${cells}</div></section>`;
}).join('');

/* ---- real ChatChip output ---- */
const bandColour = (slots, f) => CORE.slotColor(slots, f);
const chipFor = (minutesLeft, kind, detail) => {
  const span = 600000;
  const at = 1000000; // fixed clock so the render is deterministic
  const startedAt = at - span * (1 - minutesLeft);
  const wait = { kind, startedAt, endsAt: startedAt + span, reason: detail };
  const t = CORE.chipText(wait, at);
  const fraction = CORE.remainingFraction(wait.startedAt, wait.endsAt, at);
  const model = {
    ...t,
    fraction,
    color: bandColour(CORE.PRESETS.four.slots, fraction),
    onDismiss: () => {},
  };
  return render(jsxStub(ui.ChatChip, { model }));
};

const chips = [
  ['clarify, 10:00 left', chipFor(1, 'clarify', 'Which model should run the review?')],
  ['approval, 4:00 left', chipFor(0.4, 'approval', 'rm -rf build (delete build dir)')],
  ['generic, no deadline (count-up)', (() => {
    const at = 1000000;
    const wait = { kind: 'generic', startedAt: at - 83000, endsAt: null, reason: 'Waiting on you' };
    const t = CORE.chipText(wait, at);
    return render(jsxStub(ui.ChatChip, { model: { ...t, fraction: null, color: 'accent', onDismiss: () => {} } }));
  })()],
].map(([label, html]) => `<div class="chipslot"><div class="capl">${label}</div>${html}</div>`).join('');

/* ---- the send-button ring, at real button size ---- */
const sendRing = [1, 0.6, 0.24, 0.05]
  .map((f) => {
    const svg = CORE.ringSvg({
      size: 38,
      stroke: 3,
      fraction: f,
      color: CORE.slotColor(CORE.PRESETS.four.slots, f),
    });
    return `<div class="send"><div class="btnwrap"><div class="btn">↑</div><div class="overlay">${svg}</div></div>
      <div class="lab">${Math.round(f * 100)}%</div></div>`;
  })
  .join('');

const indeterminate = CORE.ringSvg({
  size: 62,
  stroke: 6,
  fraction: null,
  color: 'accent',
});

const html = `<!doctype html><meta charset="utf-8"><title>Hermes Timeout Meter preview</title>
<style>
  :root{
    --ui-accent:#8b9dff; --ui-green:#5fd08a; --ui-yellow:#e8c25a; --ui-red:#ef6b6b;
    --ui-text-primary:#e9e9ef; --ui-text-secondary:#a9a9b8; --ui-text-tertiary:#7d7d8e;
    --ui-stroke-secondary:#3a3a46; --ui-bg-elevated:#1b1b22; --ui-bg-input:#16161c;
  }
  body{background:#101015;color:var(--ui-text-primary);font:13px/1.45 ui-sans-serif,system-ui,sans-serif;margin:0;padding:28px 32px 60px}
  h1{font-size:16px;font-weight:600;margin:0 0 4px}
  h2{font-size:12px;font-weight:600;color:var(--ui-text-secondary);margin:26px 0 10px;text-transform:uppercase;letter-spacing:.07em}
  code{font-family:ui-monospace,monospace;color:var(--ui-text-secondary)}
  .def{color:var(--ui-green);font-size:10px;border:1px solid currentColor;border-radius:99px;padding:1px 6px;margin-left:6px;text-transform:none;letter-spacing:0}
  .row{display:flex;gap:14px;flex-wrap:wrap}
  .cell,.send{text-align:center;width:74px}
  .ring svg,.overlay svg{display:block;margin:0 auto}
  .lab{font-size:10px;color:var(--ui-text-tertiary);margin-top:4px}
  .tok{font-size:9px;color:var(--ui-text-tertiary);opacity:.75}
  .chipslot{margin:10px 0 18px;max-width:520px}
  .capl{font-size:10px;color:var(--ui-text-tertiary);margin-bottom:6px}
  .send{position:relative;width:74px}
  .btnwrap{position:relative;width:32px;height:32px;margin:0 auto}
  .btn{width:32px;height:32px;border-radius:9px;background:var(--ui-accent);color:#0d0d12;
       font-size:16px;line-height:32px;text-align:center}
  /* real component math: size = button height + 6, offset -3 on both axes */
  .overlay{position:absolute;top:-3px;left:-3px;pointer-events:none}
</style>
<h1>Hermes Timeout Meter — rendered from src/core.js + src/ui.js</h1>
<div style="color:var(--ui-text-secondary)">Ring starts full; its clockwise end retreats toward 12 o'clock. Colour is the band for the remaining fraction.</div>
${grid}
<h2>ChatChip (real component output)</h2>
${chips}
<h2>Send-button ring @ 38px</h2>
<div class="row">${sendRing}</div>
<h2>No deadline (indeterminate)</h2>
<div class="cell"><div class="ring">${indeterminate}</div><div class="lab">march</div></div>
`;

const out = join(ROOT, 'preview.html');
writeFileSync(out, html, 'utf8');
process.stdout.write(`preview: ${out} (${html.length} bytes)\n`);
