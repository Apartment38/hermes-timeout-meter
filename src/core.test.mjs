import test from 'node:test';
import assert from 'node:assert/strict';

import CORE from './core.js';

/* ---------------------------------------------------------------- helpers */

/** Pull the first stroke-dasharray of a fragment as [dash, gap] numbers. */
function dashPair(markup) {
  const m = /stroke-dasharray="([\d.]+) ([\d.]+)"/.exec(markup);
  assert.ok(m, 'expected a stroke-dasharray in: ' + markup);
  return [Number(m[1]), Number(m[2])];
}

function attr(markup, name) {
  const m = new RegExp(name + '="([^"]*)"').exec(markup);
  return m ? m[1] : null;
}

/** r and circumference as actually emitted. */
function radiusOf(markup) {
  const circles = markup.match(/<circle [^>]*>/g) || [];
  const r = attr(circles[circles.length - 1], 'r');
  assert.ok(r !== null, 'expected a circle with r');
  return Number(r);
}

const close = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;

/* ------------------------------------------------------------------ bands */

test('band boundaries: thresholds belong to the lower slot', () => {
  const table = [
    [1, 0],
    [0.7501, 0],
    [0.75, 1],
    [0.5001, 1],
    [0.5, 2],
    [0.2501, 2],
    [0.25, 3],
    [0.0001, 3],
    [0, 3]
  ];
  for (const [fraction, expected] of table) {
    assert.equal(CORE.bandIndex(fraction), expected, 'bandIndex(' + fraction + ')');
  }
});

test('bandIndex clamps outside [0,1] and survives junk', () => {
  assert.equal(CORE.bandIndex(1.7), 0);
  assert.equal(CORE.bandIndex(4), 0);
  assert.equal(CORE.bandIndex(-0.2), 3);
  assert.equal(CORE.bandIndex(-9), 3);
  assert.equal(CORE.bandIndex(NaN), 3);
  assert.equal(CORE.bandIndex(Infinity), 3);
  assert.equal(CORE.bandIndex('0.9'), 3);
  assert.equal(CORE.bandIndex(null), 3);
  assert.equal(CORE.bandIndex(undefined), 3);
});

test('slotColor maps bands onto the four slots', () => {
  const slots = ['accent', 'green', 'yellow', 'red'];
  assert.equal(CORE.slotColor(slots, 1.0), 'accent');
  assert.equal(CORE.slotColor(slots, 0.7501), 'accent');
  assert.equal(CORE.slotColor(slots, 0.75), 'green');
  assert.equal(CORE.slotColor(slots, 0.5001), 'green');
  assert.equal(CORE.slotColor(slots, 0.5), 'yellow');
  assert.equal(CORE.slotColor(slots, 0.2501), 'yellow');
  assert.equal(CORE.slotColor(slots, 0.25), 'red');
  assert.equal(CORE.slotColor(slots, 0), 'red');
});

test('slotColor tolerates missing/short slots', () => {
  assert.equal(CORE.slotColor(['red'], 1.0), 'red');
  assert.equal(CORE.slotColor(['red'], 0.1), 'accent');
  assert.equal(CORE.slotColor(null, 0.5), 'accent');
  assert.equal(CORE.slotColor(['accent', '', 'yellow', 'red'], 0.6), 'accent');
});

/* ---------------------------------------------------------------- presets */

test('presets match the contract table exactly', () => {
  assert.deepEqual(CORE.PRESETS.solid, {
    label: 'Solid',
    slots: ['accent', 'accent', 'accent', 'accent']
  });
  assert.deepEqual(CORE.PRESETS.two, {
    label: 'Two',
    slots: ['accent', 'accent', 'accent', 'red']
  });
  assert.deepEqual(CORE.PRESETS.three, {
    label: 'Three',
    slots: ['green', 'yellow', 'yellow', 'red']
  });
  assert.deepEqual(CORE.PRESETS.four, {
    label: 'Four',
    slots: ['accent', 'green', 'yellow', 'red']
  });
  assert.deepEqual(Object.keys(CORE.PRESETS), ['solid', 'two', 'three', 'four']);
});

test('default preset and tokens', () => {
  assert.equal(CORE.DEFAULT_PRESET, 'four');
  assert.deepEqual(CORE.TOKENS, ['accent', 'green', 'yellow', 'red']);
  assert.ok(Object.prototype.hasOwnProperty.call(CORE.PRESETS, CORE.DEFAULT_PRESET));
  for (const [name, preset] of Object.entries(CORE.PRESETS)) {
    assert.equal(preset.slots.length, 4, name + ' has four slots');
  }
});

test('every preset maps onto all four bands', () => {
  for (const [name, preset] of Object.entries(CORE.PRESETS)) {
    const slots = preset.slots;
    assert.equal(CORE.slotColor(slots, 1), slots[0], name + ' slot0');
    assert.equal(CORE.slotColor(slots, 0.75), slots[1], name + ' slot1');
    assert.equal(CORE.slotColor(slots, 0.5), slots[2], name + ' slot2');
    assert.equal(CORE.slotColor(slots, 0.25), slots[3], name + ' slot3');
  }
});

/* --------------------------------------------------------------- fraction */

test('remainingFraction clamps and nulls out', () => {
  assert.equal(CORE.remainingFraction(1000, 11000, 1000), 1);
  assert.equal(CORE.remainingFraction(1000, 11000, 6000), 0.5);
  assert.equal(CORE.remainingFraction(1000, 11000, 11000), 0);
  assert.equal(CORE.remainingFraction(1000, 11000, 20000), 0);
  assert.equal(CORE.remainingFraction(1000, 11000, 0), 1);
  assert.equal(CORE.remainingFraction(1000, 11000, 10450), 0.055);
  assert.equal(CORE.remainingFraction(1000, null, 5000), null);
  assert.equal(CORE.remainingFraction(1000, undefined, 5000), null);
  assert.equal(CORE.remainingFraction(1000, NaN, 5000), null);
  assert.equal(CORE.remainingFraction(1000, '11000', 5000), null);
  assert.equal(CORE.remainingFraction(1000, 11000, NaN), null);
  // backwards / zero-length windows degrade to 0, never to a negative fraction
  assert.equal(CORE.remainingFraction(2000, 1000, 1500), 0);
  assert.equal(CORE.remainingFraction(1000, 1000, 1000), 0);
  assert.equal(CORE.remainingFraction(1000, 1000, 999), 1);
});

/* ------------------------------------------------------------- ring: arcs */

test('depletion arc length equals fraction * circumference', () => {
  for (const fraction of [1, 0.75, 0.5, 0.25]) {
    const svg = CORE.ringSvg({ size: 20, stroke: 2, fraction, color: 'accent' });
    const r = radiusOf(svg);
    const circ = 2 * Math.PI * r;
    const [dash, gap] = dashPair(svg);
    assert.ok(close(dash, circ * fraction), 'fraction ' + fraction + ': ' + dash + ' vs ' + circ * fraction);
    assert.ok(close(dash + gap, circ), 'dash+gap must cover the circle at fraction ' + fraction);
  }
});

test('fraction 1 is a full ring (gap 0) and fraction 0 draws no arc', () => {
  const full = CORE.ringSvg({ size: 20, stroke: 2, fraction: 1 });
  const [, fullGap] = dashPair(full);
  assert.equal(fullGap, 0, 'full ring has no remainder');

  const empty = CORE.ringSvg({ size: 20, stroke: 2, fraction: 0 });
  assert.equal(/stroke-dasharray/.test(empty), false, 'no arc at fraction 0: ' + empty);
  // the faint track is still there
  assert.ok(empty.includes('opacity="0.35"'));
});

test('arc starts at 12 o\'clock and sweeps clockwise', () => {
  const svg = CORE.ringSvg({ size: 24, stroke: 3, fraction: 0.5 });
  const cx = attr(svg, 'cx');
  assert.ok(svg.includes('transform="rotate(-90 ' + cx + ' ' + cx + ')"'));
  // exactly one rotation, applied to the arc only
  assert.equal(svg.match(/rotate\(/g).length, 1);
  // arc is drawn by dasharray from the path start (12 o'clock after the rotate),
  // and SVG circle paths run clockwise, so the end retreats counterclockwise.
  const [dash] = dashPair(svg);
  assert.ok(close(dash, Math.PI * radiusOf(svg)), 'half circle at 0.5');
});

test('ring geometry is clamped and rounded, never raw', () => {
  const svg = CORE.ringSvg({ size: 9999, stroke: 9999, fraction: 0.5 });
  assert.ok(svg.includes('viewBox="0 0 512 512"'), svg.slice(0, 120));
  const r = radiusOf(svg);
  const stroke = Number(attr(svg.match(/<circle [^>]*>/)[0], 'stroke-width'));
  assert.ok(stroke <= 512 / 2, 'stroke clamped to half the box');
  assert.ok(r > 0);
  assert.ok(svg.includes('r="' + r + '"'));

  assert.ok(CORE.ringSvg({ size: -50, fraction: 0.5 }).includes('viewBox="0 0 8 8"'));
  assert.ok(CORE.ringSvg({ size: 'big', fraction: 0.5 }).includes('viewBox="0 0 18 18"'));
  assert.ok(CORE.ringSvg({ fraction: 0.5 }).includes('viewBox="0 0 18 18"'));
  assert.ok(CORE.ringSvg(null).includes('<svg'));
  assert.ok(CORE.ringSvg({ size: 40, stroke: 0.0001, fraction: 0.5 }).includes('stroke-width="0.5"'));
});

test('fraction is clamped to 0..1 and junk becomes indeterminate', () => {
  const over = CORE.ringSvg({ size: 20, stroke: 2, fraction: 5 });
  const [, gap] = dashPair(over);
  assert.equal(gap, 0, 'fraction 5 clamps to a full ring');

  const under = CORE.ringSvg({ size: 20, stroke: 2, fraction: -5 });
  assert.equal(/stroke-dasharray/.test(under), false, 'fraction -5 clamps to empty');

  for (const junk of [undefined, null, NaN, 'half']) {
    const svg = CORE.ringSvg({ size: 20, stroke: 2, fraction: junk });
    assert.ok(svg.includes('wt-ring-march'), 'junk fraction -> indeterminate: ' + String(junk));
  }
});

test('gapDeg trims the sweep without moving the start', () => {
  const svg = CORE.ringSvg({ size: 20, stroke: 2, fraction: 1, gapDeg: 90 });
  const circ = 2 * Math.PI * radiusOf(svg);
  const [dash] = dashPair(svg);
  assert.ok(close(dash, circ * 0.75, 0.05), dash + ' should be 270deg of ' + circ);

  // gapDeg clamps to 180, so a full ring loses exactly half its sweep
  const wild = CORE.ringSvg({ size: 20, stroke: 2, fraction: 1, gapDeg: 9999 });
  const [wildDash, wildGap] = dashPair(wild);
  assert.ok(wildDash > 0 && wildGap > 0);
  assert.ok(close(wildDash, circ * 0.5, 0.05), 'gap clamps to 180deg -> half ring');

  // a gap wider than the remaining sweep yields no arc at all, not a negative dash
  const swallowed = CORE.ringSvg({ size: 20, stroke: 2, fraction: 0.25, gapDeg: 180 });
  assert.equal(/stroke-dasharray/.test(swallowed), false);
});

/* ------------------------------------------------------- ring: indeterminate */

test('indeterminate markup: marching ~30% dash plus a keyframe', () => {
  const svg = CORE.ringSvg({ size: 20, stroke: 2, fraction: null, animate: true });
  const [dash, gap] = dashPair(svg);
  const circ = 2 * Math.PI * radiusOf(svg);
  assert.ok(close(dash, circ * 0.3, 0.05), 'dash is about 30% of the circumference');
  assert.ok(close(dash + gap, circ, 0.05), 'dash+gap covers the circle');
  assert.ok(svg.includes('<style>'), 'keyframe emitted when animating');
  assert.ok(svg.includes('@keyframes wt-ring-march'));
  assert.ok(svg.includes('animation:wt-ring-march'));
  assert.ok(svg.includes('stroke-dashoffset'), 'keyframe animates dashoffset');
  assert.ok(svg.includes('wt-ring-march'), 'class hooks the keyframe');
  assert.ok(svg.includes('transform="rotate(-90'));
  assert.ok(svg.includes('opacity="0.35"'), 'track present');
});

test('indeterminate march advances with phase and needs no stylesheet', () => {
  const offsetOf = (svg) => {
    const m = svg.match(/stroke-dashoffset="([-\d.]+)"/);
    return m ? Number(m[1]) : NaN;
  };
  const a = CORE.ringSvg({ size: 60, stroke: 4, fraction: null, color: 'accent', phase: 0 });
  const b = CORE.ringSvg({ size: 60, stroke: 4, fraction: null, color: 'accent', phase: 0.5 });
  const c = CORE.ringSvg({ size: 60, stroke: 4, fraction: null, color: 'accent', phase: 0.99 });

  assert.equal(a.indexOf('<style>'), -1, 'no CSS animation when the caller drives the phase');
  assert.ok(Number.isFinite(offsetOf(a)) && Number.isFinite(offsetOf(b)), 'offset is numeric');
  assert.ok(offsetOf(a) > offsetOf(b) && offsetOf(b) > offsetOf(c), 'offset advances with phase');
});

test('indeterminate with animate:false keeps the dash but drops the <style>', () => {
  const svg = CORE.ringSvg({ size: 20, stroke: 2, fraction: null, animate: false });
  assert.equal(svg.includes('<style>'), false);
  assert.equal(svg.includes('@keyframes'), false);
  assert.equal(svg.includes('animation:'), false);
  assert.ok(svg.includes('wt-ring-march'), 'dash pattern still there');
  const [dash] = dashPair(svg);
  assert.ok(close(dash, 2 * Math.PI * radiusOf(svg) * 0.3, 0.05));
});

test('determinate vs indeterminate markup is distinguishable', () => {
  const det = CORE.ringSvg({ size: 20, stroke: 2, fraction: 0.5 });
  const ind = CORE.ringSvg({ size: 20, stroke: 2, fraction: null });
  assert.equal(det.includes('<style>'), false, 'determinate never emits a keyframe');
  assert.equal(det.includes('wt-ring-march'), false);
  assert.notEqual(det, ind);
  assert.equal(det.match(/<circle /g).length, 2, 'track + arc');
  assert.equal(ind.match(/<circle /g).length, 2, 'track + dash');
});

/* ---------------------------------------------------------- injection guard */

test('resolveColor only lets tokens and #rrggbb through', () => {
  assert.equal(CORE.resolveColor('accent'), 'var(--ui-accent)');
  assert.equal(CORE.resolveColor('green'), 'var(--ui-green)');
  assert.equal(CORE.resolveColor('yellow'), 'var(--ui-yellow)');
  assert.equal(CORE.resolveColor('red'), 'var(--ui-red)');
  assert.equal(CORE.resolveColor('#aabbcc'), '#aabbcc');
  assert.equal(CORE.resolveColor('#AABBCC'), '#aabbcc');

  const hostile = [
    '#fff" onload="alert(1)',
    '"><script>alert(1)</script>',
    '#fff',
    '#ff00',
    '#gggggg',
    'red;background:url(javascript:alert(1))',
    'var(--ui-red)',
    'url(#p)',
    'expression(alert(1))',
    '',
    '   ',
    'Red ish',
    42,
    null,
    undefined,
    {},
    ['accent'],
    true
  ];
  for (const value of hostile) {
    assert.equal(CORE.resolveColor(value), 'var(--ui-accent)', 'fallback for ' + JSON.stringify(value));
  }
});

test('ringSvg neutralises hostile colors in both stroke positions', () => {
  const hostile = '#fff" onload="alert(1)';
  const svg = CORE.ringSvg({ size: 18, stroke: 2, fraction: 0.5, color: hostile, trackColor: hostile });
  assert.equal(/alert/.test(svg), false);
  assert.equal(/onload/.test(svg), false);
  assert.equal(/</.test(svg.replace(/<\/?(svg|circle|style)\b/g, '')), false, 'no stray tags');

  const strokes = [...svg.matchAll(/stroke="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(strokes.length, 2);
  for (const s of strokes) assert.equal(s, 'var(--ui-accent)');
});

test('ringSvg output keeps every colour inside the allowed set', () => {
  const cases = [
    { color: 'green', trackColor: 'yellow' },
    { color: '#123456', trackColor: '#ABCDEF' },
    { color: '<svg onload=x>', trackColor: 'javascript:alert(1)' },
    { color: undefined, trackColor: undefined },
    { color: 'red', trackColor: 'not-a-color' }
  ];
  const allowed = /^(var\(--ui-(accent|green|yellow|red)\)|var\(--ui-stroke-secondary\)|#[0-9a-f]{6})$/;
  for (const c of cases) {
    const svg = CORE.ringSvg({ size: 22, stroke: 2, fraction: 0.4, ...c });
    const strokes = [...svg.matchAll(/stroke="([^"]*)"/g)].map((m) => m[1]);
    assert.equal(strokes.length, 2);
    for (const s of strokes) assert.ok(allowed.test(s), 'bad colour survived: ' + s);
  }
  // default track is the neutral stroke var
  assert.ok(CORE.ringSvg({ size: 22, stroke: 2, fraction: 0.4 }).includes('var(--ui-stroke-secondary)'));
});

test('ringSvg never interpolates non-numeric geometry', () => {
  const svg = CORE.ringSvg({
    size: '18" onload="alert(1)',
    stroke: '"><script>',
    fraction: 0.5,
    gapDeg: 'x',
    color: 'accent'
  });
  assert.equal(/alert/.test(svg), false);
  assert.equal(/<script/.test(svg), false);
  assert.equal(/"\s+">/.test(svg), false);
  assert.ok(svg.includes('viewBox="0 0 18 18"'), 'size fell back to 18');
  // every numeric attribute is a plain number
  for (const m of svg.matchAll(/(?:width|height|cx|cy|r|stroke-width)="([^"]*)"/g)) {
    assert.match(m[1], /^[\d.]+$/, 'non-numeric geometry: ' + m[1]);
  }
});

test('markup is structurally balanced', () => {
  const svg = CORE.ringSvg({ size: 18, stroke: 2, fraction: 0.5 });
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.endsWith('</svg>'));
  assert.equal((svg.match(/<circle /g) || []).length, 2);
  assert.equal((svg.match(/<\/circle>/g) || []).length, 0, 'self-closing circles');
  assert.ok(svg.includes('fill="none"'));
  assert.ok(svg.includes('stroke-linecap="round"'));
});

/* ------------------------------------------------------------- formatClock */

test('formatClock formats and clamps', () => {
  assert.equal(CORE.formatClock(0), '0:00');
  assert.equal(CORE.formatClock(999), '0:00');
  assert.equal(CORE.formatClock(1000), '0:01');
  assert.equal(CORE.formatClock(59000), '0:59');
  assert.equal(CORE.formatClock(60000), '1:00');
  assert.equal(CORE.formatClock(522000), '8:42');
  assert.equal(CORE.formatClock(3599000), '59:59');
  assert.equal(CORE.formatClock(3600000), '1:00:00');
  assert.equal(CORE.formatClock(3723000), '1:02:03');
  assert.equal(CORE.formatClock(36000000), '10:00:00');

  assert.equal(CORE.formatClock(-1), '0:00');
  assert.equal(CORE.formatClock(-600000), '0:00');
  assert.equal(CORE.formatClock(null), '0:00');
  assert.equal(CORE.formatClock(undefined), '0:00');
  assert.equal(CORE.formatClock(NaN), '0:00');
  assert.equal(CORE.formatClock(Infinity), '0:00');
  assert.equal(CORE.formatClock('8000'), '0:00');
  assert.equal(CORE.formatClock({}), '0:00');
});

/* ---------------------------------------------------------------- chipText */

test('chipText deadlines: title, time, fraction, tone', () => {
  const base = { kind: 'clarify', startedAt: 0, endsAt: 600000, reason: 'Which file?' };
  assert.deepEqual(CORE.chipText(base, 0), {
    title: 'Waiting on you',
    detail: 'Which file?',
    time: '10:00',
    fraction: 1,
    tone: 'ok'
  });
  assert.deepEqual(CORE.chipText(base, 300000), {
    title: 'Waiting on you',
    detail: 'Which file?',
    time: '5:00',
    fraction: 0.5,
    tone: 'warn'
  });
  assert.deepEqual(CORE.chipText(base, 450000), {
    title: 'Waiting on you',
    detail: 'Which file?',
    time: '2:30',
    fraction: 0.25,
    tone: 'danger'
  });
  assert.deepEqual(CORE.chipText(base, 900000), {
    title: 'Waiting on you',
    detail: 'Which file?',
    time: '0:00',
    fraction: 0,
    tone: 'danger'
  });
});

test('chipText tones flip at the band thresholds', () => {
  const mk = (now) => CORE.chipText({ kind: 'approval', startedAt: 0, endsAt: 1000, reason: '' }, now);
  assert.equal(mk(0).tone, 'ok'); // 1.0
  assert.equal(mk(249).tone, 'ok'); // 0.751
  assert.equal(mk(250).tone, 'ok'); // 0.75 -> slot 1, still calm
  assert.equal(mk(500).tone, 'warn'); // 0.5
  assert.equal(mk(501).tone, 'warn'); // 0.499
  assert.equal(mk(750).tone, 'danger'); // 0.25
  assert.equal(mk(751).tone, 'danger'); // 0.249
});

test('chipText counts up when there is no deadline', () => {
  const wait = { kind: 'generic', startedAt: 1000, endsAt: null, reason: 'Password required' };
  const out = CORE.chipText(wait, 126000);
  assert.deepEqual(out, {
    title: 'Waiting on you',
    detail: 'Password required',
    time: 'waiting 2:05',
    fraction: null,
    tone: 'ok'
  });
});

test('chipText tolerates missing fields', () => {
  const out = CORE.chipText({}, 0);
  assert.equal(out.title, 'Waiting on you');
  assert.equal(out.detail, '');
  assert.equal(out.time, 'waiting 0:00');
  assert.equal(out.fraction, null);
  assert.equal(out.tone, 'ok');

  const noDetail = CORE.chipText({ kind: 'approval', startedAt: 0, endsAt: 1000 }, 0);
  assert.equal(noDetail.detail, '');
  assert.equal(CORE.chipText(null, 0).title, 'Waiting on you');
});

test('chipText time never goes negative past the deadline', () => {
  const out = CORE.chipText({ kind: 'clarify', startedAt: 0, endsAt: 1000, reason: '' }, 5000);
  assert.equal(out.time, '0:00');
  assert.equal(out.fraction, 0);
});

/* ------------------------------------------------------------ api surface */

test('normalizeTimeoutSec clamps to [0, 86400] and maps unlimited to 0', () => {
  assert.equal(CORE.normalizeTimeoutSec(900), 900);
  assert.equal(CORE.normalizeTimeoutSec('900'), 900);
  assert.equal(CORE.normalizeTimeoutSec(90.9), 90);
  assert.equal(CORE.normalizeTimeoutSec(0), 0);
  assert.equal(CORE.normalizeTimeoutSec(-1), 0, '<= 0 is Hermes unlimited');
  assert.equal(CORE.normalizeTimeoutSec(999999), 86400);
  assert.equal(CORE.normalizeTimeoutSec('soon'), null);
  assert.equal(CORE.normalizeTimeoutSec(undefined), null);
  assert.equal(CORE.normalizeTimeoutSec(null), null, 'null is not a numeric timeout');
  assert.equal(CORE.normalizeTimeoutSec(''), null, 'empty string is not unlimited');
  assert.equal(CORE.normalizeTimeoutSec('   '), null, 'whitespace string is not unlimited');
  assert.equal(CORE.normalizeTimeoutSec(false), null, 'boolean false is rejected');
  assert.equal(CORE.normalizeTimeoutSec(true), null, 'boolean true is rejected');
});

test('clarifyTimeoutFromConfig mirrors the core resolver precedence', () => {
  assert.equal(CORE.clarifyTimeoutFromConfig({ agent: { clarify_timeout: 900 } }), 900);
  assert.equal(
    CORE.clarifyTimeoutFromConfig({ agent: { clarify_timeout: 900 }, clarify: { timeout: 42 } }),
    42,
    'explicit legacy clarify.timeout wins over agent.clarify_timeout'
  );
  assert.equal(CORE.clarifyTimeoutFromConfig({ agent: { clarify_timeout: 0 } }), 0, '0 = unlimited');
  assert.equal(CORE.clarifyTimeoutFromConfig({ agent: { clarify_timeout: -5 } }), 0);
  assert.equal(CORE.clarifyTimeoutFromConfig({ agent: {} }), 90, 'agent section present, key unset: core default');
  assert.equal(CORE.clarifyTimeoutFromConfig({ agent: { clarify_timeout: '' } }), 90, 'blank string falls back to core default');
  assert.equal(CORE.clarifyTimeoutFromConfig({ agent: { clarify_timeout: false } }), 90, 'boolean falls back to core default');
  assert.equal(CORE.clarifyTimeoutFromConfig({}), null, 'empty bag: nothing was read');
  assert.equal(
    CORE.clarifyTimeoutFromConfig({ display: { skin: 'morrow' }, approvals: { mode: 'off' } }),
    null,
    'Desktop owner projection (no agent section) is not-read, never a fabricated 90'
  );
  assert.equal(CORE.clarifyTimeoutFromConfig({ agent: { clarify_timeout: 'later' } }), 90, 'non-numeric falls back to the core default');
  assert.equal(CORE.clarifyTimeoutFromConfig(null), null, 'nothing read');
  assert.equal(CORE.clarifyTimeoutFromConfig(undefined), null);
});

/* ---------------------------------------------------------- animation SVG */

test('workingSvg produces SVG markup for each animation type', () => {
  const anims = Object.keys(CORE.WORKING_ANIMS);
  assert.ok(anims.length > 0, 'at least one working animation');
  for (const anim of anims) {
    const svg = CORE.workingSvg({ size: 18, stroke: 2, anim, color: 'accent' });
    assert.ok(svg.startsWith('<svg '), anim + ' starts with <svg');
    assert.ok(svg.endsWith('</svg>'), anim + ' ends with </svg>');
    const strokes = [...svg.matchAll(/stroke="([^"]*)"/g)].map((m) => m[1]);
    const fills = [...svg.matchAll(/fill="([^"]*)"/g)].map((m) => m[1]);
    const allowed = /^(var\(--ui-(accent|green|yellow|red)\)|var\(--ui-stroke-secondary\)|none|#[0-9a-f]{6})$/;
    for (const s of strokes) {
      assert.ok(allowed.test(s), anim + ' stroke colour safe: ' + s);
    }
    for (const f of fills) {
      assert.ok(allowed.test(f), anim + ' fill colour safe: ' + f);
    }
  }
});

test('workingSvg defaults to marching-ring when anim is unknown', () => {
  const svg = CORE.workingSvg({ size: 18, color: 'accent' });
  assert.ok(svg.indexOf('wt-march') !== -1, 'defaults to marching ring');
  const unknown = CORE.workingSvg({ size: 18, color: 'accent', anim: 'nonexistent' });
  assert.ok(unknown.indexOf('wt-march') !== -1, 'unknown anim falls back');
});

test('workingSvg spinner produces spinner-like markup', () => {
  const svg = CORE.workingSvg({ size: 18, stroke: 2, anim: 'spinner', color: 'accent' });
  assert.ok(svg.indexOf('wt-spin') !== -1, 'spinner has spin class');
  assert.ok(svg.indexOf('@keyframes wt-spin') !== -1, 'spinner defines its own keyframe when standalone');
  assert.ok(svg.indexOf('opacity="0.25"') !== -1, 'track is faint');
});

test('workingSvg orbit produces orbit-like markup', () => {
  const svg = CORE.workingSvg({ size: 18, stroke: 2, anim: 'orbit', color: 'accent' });
  assert.ok(svg.indexOf('wt-orbit') !== -1, 'orbit has orbit class');
  assert.ok(svg.indexOf('@keyframes wt-orbit') !== -1, 'orbit defines its own keyframe when standalone');
  assert.ok(svg.indexOf('stroke-dasharray') !== -1, 'orbit has dasharray');
});

test('workingSvg pulse-ring produces pulsing ring markup', () => {
  const svg = CORE.workingSvg({ size: 18, stroke: 2, anim: 'pulse-ring', color: 'accent' });
  assert.ok(svg.indexOf('wt-pulse') !== -1, 'pulse has pulse class');
  assert.ok(svg.indexOf('opacity') !== -1, 'pulse has opacity');
});

test('workingSvg bounce-dots produces dot markup and bounces vertically with phase', () => {
  const svg = CORE.workingSvg({ size: 24, stroke: 2, anim: 'bounce-dots', color: 'accent' });
  const circles = svg.match(/<circle /g) || [];
  assert.equal(circles.length, 3, 'three bouncing dots');
  assert.ok(svg.indexOf('wt-b1') !== -1, 'bounce1 class');

  const p0 = CORE.workingSvg({ size: 24, stroke: 2, anim: 'bounce-dots', color: 'accent', phase: 0 });
  const p25 = CORE.workingSvg({ size: 24, stroke: 2, anim: 'bounce-dots', color: 'accent', phase: 0.25 });
  const ys = (markup) => [...markup.matchAll(/cy="([^"]+)"/g)].map((m) => Number(m[1]));
  assert.notDeepEqual(ys(p0), ys(p25), 'phase-driven bounce-dots moves dots vertically');
});

test('workingSvg scope disambiguates orb <defs> ids and neutralises hostile input', () => {
  const a = CORE.workingSvg({ size: 28, anim: 'orb-flare', color: 'accent', phase: 0.2, scope: 'chip' });
  const b = CORE.workingSvg({ size: 28, anim: 'orb-flare', color: 'accent', phase: 0.2, scope: 'prev-idle' });
  assert.ok(a.includes('id="wt-c-orb-flare-28-chip"'), 'chip scope applied to clipPath id');
  assert.ok(b.includes('id="wt-c-orb-flare-28-prev-idle"'), 'preview scope applied to clipPath id');
  assert.notEqual(a, b, 'distinct scopes prevent duplicate SVG ids');

  const hostile = CORE.workingSvg({ size: 28, anim: 'orb-flare', color: 'accent', phase: 0.2, scope: '" onload="alert(1)' });
  assert.equal(hostile.indexOf('onload'), -1, 'hostile scope dropped');
  assert.ok(hostile.includes('id="wt-c-orb-flare-28"'), 'invalid scope falls back to unscoped id');
});

test('waitingSvg produces countdown ring for each track type', () => {
  const anims = Object.keys(CORE.WAITING_ANIMS);
  assert.ok(anims.length > 0, 'at least one waiting animation');
  for (const anim of anims) {
    const svg = CORE.waitingSvg({ size: 18, stroke: 2, fraction: 0.5, anim, color: 'accent' });
    assert.ok(svg.startsWith('<svg '), anim + ' starts with <svg');
    assert.ok(svg.endsWith('</svg>'), anim + ' ends with </svg>');
    assert.ok(svg.indexOf('stroke-dasharray') !== -1, anim + ' has dasharray for arc');
  }
});

test('waitingSvg defaults to fade-ring when anim is unknown', () => {
  const svg = CORE.waitingSvg({ size: 18, fraction: 0.5, color: 'accent' });
  assert.ok(svg.indexOf('opacity="0.35"') !== -1, 'defaults to fade track');
});

test('waitingSvg pulse-track emits the wt-ptrack class', () => {
  const svg = CORE.waitingSvg({ size: 18, fraction: 0.75, anim: 'pulse-track', color: 'accent' });
  assert.ok(svg.indexOf('wt-ptrack') !== -1, 'pulse-track class present');
  assert.ok(svg.indexOf('@keyframes wt-pulse') !== -1, 'pulse-track defines its own keyframe when standalone');
  assert.ok(svg.indexOf('data-wt-arc="1"') !== -1, 'depletion arc carries data-wt-arc marker');
});

test('waitingSvg orbit-track emits dotted track with wt-otrack class', () => {
  const svg = CORE.waitingSvg({ size: 18, fraction: 0.6, anim: 'orbit-track', color: 'accent' });
  assert.ok(svg.indexOf('wt-otrack') !== -1, 'orbit-track class present');
  assert.ok(svg.indexOf('@keyframes wt-orbit') !== -1, 'orbit-track defines its own keyframe when standalone');
  assert.ok(svg.indexOf('stroke-dasharray') !== -1, 'orbit-track has dasharray');
});

test('waitingSvg phase-drives pulse-track opacity from nowMs (no CSS restart)', () => {
  const a = CORE.waitingSvg({ size: 20, stroke: 2, fraction: 0.75, anim: 'pulse-track', color: 'accent', nowMs: 0 });
  const b = CORE.waitingSvg({ size: 20, stroke: 2, fraction: 0.75, anim: 'pulse-track', color: 'accent', nowMs: 1000 });
  assert.equal(a.indexOf('<style>'), -1, 'no <style> when phase-driven');
  assert.equal(a.indexOf('wt-ptrack'), -1, 'no CSS class when phase-driven');
  assert.notEqual(a, b, 'opacity advances with the clock');
  assert.match(a, /opacity="0\.25"/);
  assert.match(b, /opacity="1"/);
});

test('waitingSvg phase-drives orbit-track dash offset from nowMs', () => {
  const a = CORE.waitingSvg({ size: 20, stroke: 2, fraction: 0.6, anim: 'orbit-track', color: 'accent', nowMs: 0 });
  const b = CORE.waitingSvg({ size: 20, stroke: 2, fraction: 0.6, anim: 'orbit-track', color: 'accent', nowMs: 2000 });
  assert.equal(a.indexOf('<style>'), -1, 'no <style> when phase-driven');
  assert.equal(a.indexOf('wt-otrack'), -1, 'no CSS class when phase-driven');
  assert.notEqual(a, b, 'dash offset advances with the clock');
  assert.ok(b.indexOf('stroke-dashoffset="-28.274"') !== -1, 'half an orbit shifts by half the circumference');
});

test('workingSvg/waitingSvg never interpolate hostile input', () => {
  for (const svgFn of [CORE.workingSvg, CORE.waitingSvg]) {
    const opts = { size: 18, color: '<script>alert(1)</script>', anim: 'spinner' };
    if (svgFn === CORE.waitingSvg) opts.fraction = 0.5;
    const svg = svgFn(opts);
    assert.equal(svg.indexOf('alert'), -1, 'no script survives');
    assert.equal(svg.indexOf('<script'), -1, 'no tag survives');
    // Check stroke AND fill for hostile content
    const colourAttrs = [...svg.matchAll(/(?:stroke|fill)="([^"]*)"/g)].map((m) => m[1]);
    for (const s of colourAttrs) assert.ok(!s.includes('<'), 'no markup in colour: ' + s);
  }
});

test('video animations: all 15 grid, orb, and 3D particle options animate and respect overlay color', () => {
  const videoAnims = [
    'grid-sweep', 'grid-diagonal', 'grid-perimeter', 'grid-shimmer', 'grid-checker',
    'orb-flare', 'orb-bands', 'orb-streaks', 'orb-halo', 'orb-radial',
    'dots-sparse', 'dots-mesh', 'dots-spiral', 'dots-bands', 'dots-orbital'
  ];
  for (const anim of videoAnims) {
    assert.ok(CORE.WORKING_ANIMS[anim], anim + ' registered in WORKING_ANIMS');
    assert.ok(CORE.IDLE_ANIMS[anim], anim + ' registered in IDLE_ANIMS');
    const a = CORE.workingSvg({ size: 28, anim, color: '#33aaff', phase: 0 });
    const b = CORE.workingSvg({ size: 28, anim, color: '#33aaff', phase: 0.35 });
    assert.ok(a.startsWith('<svg ') && a.endsWith('</svg>'), anim + ' returns valid SVG');
    assert.ok(a.includes('#33aaff'), anim + ' applies custom hex overlay colour');
    assert.notEqual(a, b, anim + ' advances with phase');
    const hostile = CORE.workingSvg({ size: 28, anim, color: '"><script>alert(1)</script>', phase: 0.2 });
    assert.equal(hostile.indexOf('<script'), -1, anim + ' neutralises hostile color');
    assert.ok(hostile.includes('var(--ui-accent)'), anim + ' falls back to accent for hostile color');
  }
  assert.equal(CORE.DEFAULT_SEND_WORKING_ANIM, 'none');
  assert.deepEqual(Object.keys(CORE.SEND_WORKING_ANIMS), ['none', 'marching-ring', 'spinner', 'orbit', 'pulse-ring']);
  assert.equal(CORE.DEFAULT_IDLE_ANIM, 'none');
  assert.ok(CORE.IDLE_ANIMS.none, 'IDLE_ANIMS has none option');
  for (const key of Object.keys(CORE.WORKING_ANIMS)) {
    assert.ok(CORE.IDLE_ANIMS[key], 'IDLE_ANIMS mirrors WORKING_ANIMS key: ' + key);
  }
});

test('chipText handles idle and busy kinds cleanly', () => {
  const out = CORE.chipText({ kind: 'idle', startedAt: 1000, endsAt: null, reason: '' }, 5000);
  assert.deepEqual(out, {
    title: 'Idle',
    detail: '',
    time: '',
    fraction: null,
    tone: 'ok'
  });
  const busy = CORE.chipText({ kind: 'busy', startedAt: 1000, endsAt: null, reason: '' }, 13000);
  assert.deepEqual(busy, {
    title: 'Working',
    detail: '',
    time: '0:12',
    fraction: null,
    tone: 'ok'
  });
});

test('exported API surface', () => {
  assert.deepEqual(Object.keys(CORE).sort(), [
    'DEFAULT_IDLE_ANIM',
    'DEFAULT_PRESET',
    'DEFAULT_SEND_WORKING_ANIM',
    'DEFAULT_WAITING_ANIM',
    'DEFAULT_WORKING_ANIM',
    'IDLE_ANIMS',
    'MAX_TIMEOUT_SEC',
    'PRESETS',
    'SEND_WORKING_ANIMS',
    'TOKENS',
    'WAITING_ANIMS',
    'WORKING_ANIMS',
    'bandIndex',
    'chipText',
    'clarifyTimeoutFromConfig',
    'formatClock',
    'normalizeTimeoutSec',
    'remainingFraction',
    'resolveColor',
    'ringSvg',
    'slotColor',
    'waitingSvg',
    'workingSvg'
  ]);
  for (const fn of ['bandIndex', 'slotColor', 'remainingFraction', 'formatClock', 'ringSvg', 'chipText', 'resolveColor', 'normalizeTimeoutSec', 'clarifyTimeoutFromConfig', 'workingSvg', 'waitingSvg']) {
    assert.equal(typeof CORE[fn], 'function', fn + ' is a function');
  }
});
