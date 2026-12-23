/*
 * UI contract tests for the Hermes Timeout Meter desktop plugin.
 *
 * Runs under plain `node --test` — no DOM, no React, no packages. `jsx` is a
 * stub that returns `{ type, props }`, and the hooks are inert. CORE is a stub
 * that mirrors the real guard semantics (resolveColor only accepts a token or
 * /^#[0-9a-f]{6}$/i), which is what makes the "raw slot value into ringSvg"
 * plumbing testable.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import WT_UI from './ui.js';

/* ------------------------------------------------------------------ stubs */

const HEX_RE = /^#[0-9a-f]{6}$/i;
const TOKENS = ['accent', 'green', 'yellow', 'red'];

function jsx(type, props) {
  return { type, props: props || {} };
}

const hookCalls = { useState: 0, useRef: 0, useEffect: 0, useMemo: 0 };

const hooks = {
  useState(initial) {
    hookCalls.useState += 1;
    return [initial, function noopSetState() {}];
  },
  useRef(initial) {
    hookCalls.useRef += 1;
    return { current: initial === undefined ? null : initial };
  },
  useEffect() {
    hookCalls.useEffect += 1;
  },
  useMemo(fn) {
    hookCalls.useMemo += 1;
    return fn();
  }
};

function resolveColor(value) {
  const v = value === null || value === undefined ? '' : String(value);
  if (TOKENS.indexOf(v) !== -1) return 'var(--ui-' + v + ')';
  if (HEX_RE.test(v)) return v.toLowerCase();
  return 'var(--ui-accent)';
}

function bandIndex(fraction) {
  const f = Math.min(1, Math.max(0, Number(fraction)));
  if (f > 0.75) return 0;
  if (f > 0.5) return 1;
  if (f > 0.25) return 2;
  return 3;
}

const CORE = {
  TOKENS,
  DEFAULT_PRESET: 'four',
  PRESETS: {
    solid: { label: 'Solid', slots: ['accent', 'accent', 'accent', 'accent'] },
    two: { label: 'Two', slots: ['accent', 'accent', 'accent', 'red'] },
    three: { label: 'Three', slots: ['green', 'yellow', 'yellow', 'red'] },
    four: { label: 'Four', slots: ['accent', 'green', 'yellow', 'red'] }
  },
  resolveColor,
  bandIndex,
  slotColor(slots, fraction) {
    return slots[bandIndex(fraction)];
  },
  ringSvg(opts) {
    const o = opts || {};
    const size = Number(o.size) || 16;
    const stroke = Number(o.stroke) || 2;
    const r = (size - stroke) / 2;
    const color = resolveColor(o.color);
    const frac = o.fraction === null || o.fraction === undefined ? null : Math.min(1, Math.max(0, Number(o.fraction)));
    // Deliberately echoes the resolved colour so tests can prove the guard ran.
    return (
      '<svg viewBox="0 0 ' + size + ' ' + size + '" data-size="' + size + '" data-fraction="' +
      (frac === null ? 'indeterminate' : String(frac)) + '" data-animate="' + (o.animate === false ? '0' : '1') + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r +
      '" fill="none" stroke="' + color + '" stroke-width="' + stroke + '" />' +
      '</svg>'
    );
  },
  workingSvg(opts) {
    const o = opts || {};
    return (
      '<svg data-size="' + (o.size || 16) + '" data-kind="working" data-anim="' + o.anim + '">' +
      '<circle stroke="' + resolveColor(o.color) + '" /></svg>'
    );
  },
  waitingSvg(opts) {
    const o = opts || {};
    return (
      '<svg data-size="' + (o.size || 16) + '" data-kind="waiting" data-anim="' + o.anim +
      '" data-fraction="' + o.fraction + '" data-now="' + (o.nowMs === undefined || o.nowMs === null ? 'none' : 'set') + '">' +
      '<circle stroke="' + resolveColor(o.color) + '" /></svg>'
    );
  },
  chipText(wait, nowMs) {
    return {
      title: wait && wait.kind === 'approval' ? 'Approval needed' : 'Waiting on you',
      detail: (wait && wait.reason) || '',
      time: '0:42',
      fraction: 0.25,
      tone: 'danger'
    };
  }
};

function makeUI(extra) {
  return WT_UI.create(Object.assign({ jsx, CORE }, hooks, extra || {}));
}

/* ------------------------------------------------------------- tree helpers */

function isElement(node) {
  return !!node && typeof node === 'object' && !Array.isArray(node) && 'props' in node;
}

/** Depth-first walk over children; returns every node matching `pred`. */
function findAll(node, pred, out) {
  const acc = out || [];
  if (node === null || node === undefined || typeof node === 'boolean') return acc;
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, pred, acc);
    return acc;
  }
  if (typeof node !== 'object') return acc;
  if (pred(node)) acc.push(node);
  if (node.props && node.props.children !== undefined) findAll(node.props.children, pred, acc);
  return acc;
}

function allText(node) {
  let text = '';
  const visit = (n) => {
    if (n === null || n === undefined || typeof n === 'boolean') return;
    if (typeof n === 'string' || typeof n === 'number') { text += String(n); return; }
    if (Array.isArray(n)) { n.forEach(visit); return; }
    if (n.properties) { visit(n.properties.children); return; }
    if (n.props) visit(n.props.children);
  };
  visit(node);
  return text;
}

function byType(type) {
  return (n) => isElement(n) && n.type === type;
}

/* ------------------------------------------------------------------ tests */

test('SettingsPage: enable, timer, and chip-element switches', () => {
  const ui = makeUI();
  const tree = ui.SettingsPage({ settings: {}, setSettings() {} });
  const switches = findAll(tree, (n) => isElement(n) && n.props.role === 'switch');
  assert.equal(switches.length, 10, 'expected ten switches');
  const ids = switches.map((s) => s.props['data-wt-switch']).sort();
  assert.deepEqual(ids, [
    'chatChip',
    'sendRing',
    'showChipAnim',
    'showChipDetail',
    'showChipDismiss',
    'showChipDot',
    'showChipStatus',
    'showIdleTimer',
    'showWaitingTimer',
    'showWorkingTimer'
  ]);
  for (const s of switches) {
    assert.equal(s.type, 'button');
    const id = s.props['data-wt-switch'];
    assert.equal(s.props['aria-checked'], id !== 'showIdleTimer', id + ' default state');
  }
});

test('SettingsPage: four presets plus custom with the contract slot tables', () => {
  const ui = makeUI();
  const calls = [];
  const tree = ui.SettingsPage({ settings: {}, setSettings: (s) => calls.push(s) });
  const buttons = findAll(tree, (n) => isElement(n) && n.props['data-wt-preset'] !== undefined);
  assert.equal(buttons.length, 5);
  assert.deepEqual(buttons.map((b) => b.props['data-wt-preset']), ['solid', 'two', 'three', 'four', 'custom']);
  assert.deepEqual(buttons.map((b) => allText(b)), ['Solid', 'Two', 'Three', 'Four', 'Custom']);

  buttons[2].props.onClick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].preset, 'three');
  assert.deepEqual(calls[0].slots, ['green', 'yellow', 'yellow', 'red']);

  buttons[0].props.onClick();
  assert.deepEqual(calls[1].slots, ['accent', 'accent', 'accent', 'accent']);

  buttons[4].props.onClick();
  assert.equal(calls[2].preset, 'custom');
});

test('SettingsPage: four colour inputs with band labels, token selects and hex binding', () => {
  const ui = makeUI();
  const settings = {
    slots: ['accent', '#00ff88', 'yellow', 'red'],
    preset: 'four',
    chatChip: true,
    sendRing: true
  };
  const tree = ui.SettingsPage({ settings, setSettings() {} });

  const colorInputs = findAll(
    tree,
    (n) => byType('input')(n) && n.props.type === 'color' && n.props['data-wt-hex'] !== undefined
  );
  assert.equal(colorInputs.length, 4, 'expected four waiting-ring <input type="color">');
  assert.deepEqual(colorInputs.map((i) => i.props['data-wt-hex']), [0, 1, 2, 3]);
  // Token slot -> control placeholder; hex slot -> the actual hex.
  assert.equal(colorInputs[0].props.value, '#808080');
  assert.equal(colorInputs[1].props.value, '#00ff88');
  for (const input of colorInputs) assert.equal(input.type, 'input');

  const sendColorInputs = findAll(
    tree,
    (n) => byType('input')(n) && n.props.type === 'color' && n.props['data-wt-send-hex'] !== undefined
  );
  assert.equal(sendColorInputs.length, 4, 'expected four send-ring <input type="color">');
  assert.deepEqual(sendColorInputs.map((i) => i.props['data-wt-send-hex']), [0, 1, 2, 3]);

  const selects = findAll(tree, (n) => isElement(n) && n.props['data-wt-token'] !== undefined);
  assert.equal(selects.length, 4);
  const EXPECTED_ACCENTS = ['#0302f1', '#6d2cd8', '#ae1950', '#c21515', '#a14101', '#f1f200', '#00f178', '#00f1f1', '#ffffff'];
  for (const sel of selects) {
    const values = findAll(sel, byType('option')).map((o) => o.props.value);
    TOKENS.forEach((t) => assert.ok(values.indexOf(t) !== -1, 'select exposes token ' + t));
    EXPECTED_ACCENTS.forEach((c) => assert.ok(values.indexOf(c) !== -1, 'select exposes accent/white ' + c));
  }
  const sendSelects = findAll(tree, (n) => isElement(n) && n.props['data-wt-send-token'] !== undefined);
  assert.equal(sendSelects.length, 4, 'send ring has its own four token selects');
  for (const sel of sendSelects) {
    const values = findAll(sel, byType('option')).map((o) => o.props.value);
    EXPECTED_ACCENTS.forEach((c) => assert.ok(values.indexOf(c) !== -1, 'send select exposes accent/white ' + c));
  }

  const text = allText(tree);
  ['100-75%', '75-50%', '50-25%', '25-0%'].forEach((label) => {
    assert.ok(text.indexOf(label) !== -1, 'band label ' + label + ' present');
  });

  const test30 = findAll(tree, (n) => isElement(n) && n.props['data-wt-test'] !== undefined);
  assert.equal(test30.length, 1);
  assert.equal(allText(test30[0]), 'Test 15s wait');
});

test('SettingsPage: slot edits and switch toggles write through setSettings', () => {
  const ui = makeUI();
  const calls = [];
  const settings = { slots: ['accent', 'green', 'yellow', 'red'], preset: 'four', chatChip: true, sendRing: true };
  const tree = ui.SettingsPage({ settings, setSettings: (s) => calls.push(s) });

  const selects = findAll(tree, (n) => isElement(n) && n.props['data-wt-token'] !== undefined);
  selects[2].props.onChange({ target: { value: 'red' } });
  assert.deepEqual(calls[0].slots, ['accent', 'green', 'red', 'red']);
  assert.equal(calls[0].preset, 'custom', 'customizing a band colour automatically switches preset to custom');

  const colorInputs = findAll(tree, (n) => isElement(n) && n.props['data-wt-hex'] !== undefined);
  colorInputs[0].props.onChange({ target: { value: '#123456' } });
  assert.deepEqual(calls[1].slots, ['#123456', 'green', 'yellow', 'red']);
  assert.equal(calls[1].preset, 'custom', 'customizing via hex picker automatically switches preset to custom');

  const switchOn = findAll(tree, (n) => isElement(n) && n.props['data-wt-switch'] === 'sendRing')[0];
  switchOn.props.onClick();
  assert.equal(calls[2].sendRing, false);
  // untouched keys survive the patch
  assert.deepEqual(calls[2].slots, ['accent', 'green', 'yellow', 'red']);
  assert.equal(calls[2].chatChip, true);
});

test('SettingsPage: live 48px preview ring and Test 15s wait hook', () => {
  const ui = makeUI();
  let tested = 0;
  const settings = { slots: ['accent', 'green', 'yellow', 'red'], preset: 'four', onTest: () => { tested += 1; } };
  const tree = ui.SettingsPage({ settings, setSettings() {} });

  const preview = findAll(tree, (n) => isElement(n) && n.props['data-wt-preview'] === true);
  assert.equal(preview.length, 1);
  const ringEl = preview[0].props.children[0];
  assert.equal(ringEl.type, ui.AnimatedPreview, 'preview ring is the animated component');
  const renderedRing = ringEl.type(ringEl.props);
  const html = renderedRing.props.dangerouslySetInnerHTML.__html;
  assert.ok(html.indexOf('<svg') === 0, 'preview ring is mounted as markup');
  assert.match(html, /data-size="48"/);
  assert.equal(renderedRing.props.style.width, '48px');

  // Ring around send and its customization live at the top of Settings,
  // followed by the chat-chip toggle, Test buttons, timer switches, and remaining switches.
  const order = findAll(tree, (n) => isElement(n) && (n.props['data-wt-switch'] !== undefined || n.props['data-wt-test'] !== undefined))
    .map((n) => (n.props['data-wt-test'] !== undefined ? 'TEST' : n.props['data-wt-switch']));
  assert.deepEqual(order.slice(0, 11), [
    'sendRing',
    'chatChip',
    'TEST',
    'showWaitingTimer',
    'showWorkingTimer',
    'showIdleTimer',
    'showChipDot',
    'showChipStatus',
    'showChipDetail',
    'showChipAnim',
    'showChipDismiss'
  ]);

  const serializedTop = JSON.stringify(tree);
  assert.ok(
    serializedTop.indexOf('data-wt-send-ring-section') < serializedTop.indexOf('"data-wt-row":"chatChip"'),
    'ring-around-send customization section precedes chatChip at the top of the page'
  );

  // The animated preview sits to the left of the colour pickers.
  const serialized = JSON.stringify(tree);
  const previewAt = serialized.indexOf('data-wt-preview');
  const pickersAt = serialized.indexOf('data-wt-slot');
  assert.ok(previewAt !== -1 && pickersAt !== -1 && previewAt < pickersAt, 'preview precedes the colour pickers');

  const test30 = findAll(tree, (n) => isElement(n) && n.props['data-wt-test'] !== undefined)[0];
  test30.props.onClick();
  assert.equal(tested, 1);
  assert.doesNotThrow(() => test30.props.onClick({ type: 'click' }));
  assert.equal(tested, 2);

  // Test 15s working button sits next to Test 15s wait and triggers previewWorking(15).
  let testedWorking = 0;
  const previewTree = ui.SettingsPage({
    settings,
    setSettings() {},
    previewWorking: (secs) => { testedWorking = secs; },
    previewModel: { title: 'Waiting on you', detail: 'Preview wait', time: '0:15', fraction: 1, tone: 'ok' }
  });
  const switchesBox = findAll(previewTree, (n) => isElement(n) && n.props.key === 'switches')[0];
  const kids = switchesBox.props.children;
  const testRowIdx = kids.findIndex((c) => isElement(c) && c.props['data-wt-test-actions'] === true);
  assert.ok(testRowIdx > 0, 'test-actions row found in switches');
  assert.equal(kids[testRowIdx - 1].type, ui.ChatChip, '15s wait ChatChip preview sits directly above test buttons');
  const testWorkBtn = findAll(kids[testRowIdx], (n) => isElement(n) && n.props['data-wt-test-working'] === '15s')[0];
  assert.ok(testWorkBtn, 'Test 15s working button sits alongside Test 15s wait');
  assert.equal(allText(testWorkBtn), 'Test 15s working');
  testWorkBtn.props.onClick();
  assert.equal(testedWorking, 15);
});

test('SettingsPage + ChatChip: animation side, timer side, and per-state timer toggles', () => {
  const ui = makeUI();
  const calls = [];
  const tree = ui.SettingsPage({ settings: {}, setSettings: (s) => calls.push(s) });

  const animLeft = findAll(tree, (n) => isElement(n) && n.props['data-wt-chip-anim-side'] === 'left')[0];
  const animCenter = findAll(tree, (n) => isElement(n) && n.props['data-wt-chip-anim-side'] === 'center')[0];
  const animRight = findAll(tree, (n) => isElement(n) && n.props['data-wt-chip-anim-side'] === 'right')[0];
  const timerLeft = findAll(tree, (n) => isElement(n) && n.props['data-wt-chip-timer-side'] === 'left')[0];
  const timerRight = findAll(tree, (n) => isElement(n) && n.props['data-wt-chip-timer-side'] === 'right')[0];
  assert.ok(animLeft && animCenter && animRight && timerLeft && timerRight, 'left/center/right position buttons present');
  assert.equal(animRight.props['aria-pressed'], true, 'animation defaults to right');
  assert.equal(timerRight.props['aria-pressed'], true, 'timer defaults to right');

  animLeft.props.onClick();
  assert.equal(calls[0].chipAnimSide, 'left');
  animCenter.props.onClick();
  assert.equal(calls[1].chipAnimSide, 'center');
  timerLeft.props.onClick();
  assert.equal(calls[2].chipTimerSide, 'left');

  // Animation size slider writes chipAnimSize and scales the ChatChip ring.
  const sizeInput = findAll(tree, (n) => isElement(n) && n.props['data-wt-chip-anim-size'] === true)[0];
  assert.ok(sizeInput, 'animation size range input present');
  assert.equal(sizeInput.props.value, 18);
  sizeInput.props.onChange({ target: { value: '32' } });
  assert.equal(calls[3].chipAnimSize, 32);

  // ChatChip default (right/right): [tone, title, detail, time, ring, dismiss]
  const baseModel = {
    kind: 'clarify',
    title: 'Waiting on you',
    detail: 'Confirm deploy',
    time: '0:42',
    fraction: 0.5,
    tone: 'warn',
    color: 'yellow'
  };
  const chipRight = ui.ChatChip({ model: baseModel });
  assert.deepEqual(chipRight.props.children.map((c) => c.props.key), ['tone', 'title', 'detail', 'time', 'ring', 'dismiss']);

  // Animation on left replaces tone dot; timer on left sits right after status title.
  const chipLeft = ui.ChatChip({
    model: Object.assign({}, baseModel, { chipAnimSide: 'left', chipTimerSide: 'left' })
  });
  assert.deepEqual(chipLeft.props.children.map((c) => c.props.key), ['ring', 'title', 'time', 'detail', 'dismiss']);

  // Animation in center sits between left and right flex spacers, keeping tone dot on left.
  const chipCenter = ui.ChatChip({
    model: Object.assign({}, baseModel, { chipAnimSide: 'center' })
  });
  assert.deepEqual(chipCenter.props.children.map((c) => c.props.key), ['tone', 'title', 'detail', 'spacer-left', 'ring', 'spacer-right', 'time', 'dismiss']);

  // Per-state timer toggles hide/show the timer span for waiting, working, and idle.
  const waitHidden = ui.ChatChip({ model: Object.assign({}, baseModel, { showWaitingTimer: false }) });
  assert.equal(findAll(waitHidden, (n) => isElement(n) && n.props['data-wt-time'] === true).length, 0, 'waiting timer hidden');

  const workHidden = ui.ChatChip({
    model: { kind: 'busy', title: 'Working', detail: '', time: 'waiting 0:12', fraction: null, tone: 'ok', showWorkingTimer: false }
  });
  assert.equal(findAll(workHidden, (n) => isElement(n) && n.props['data-wt-time'] === true).length, 0, 'working timer hidden');

  const idleOff = ui.ChatChip({
    model: { kind: 'idle', title: 'Idle', detail: '', time: '0:05', fraction: null, tone: 'ok', idleAnim: 'spinner', showIdleTimer: false }
  });
  assert.equal(findAll(idleOff, (n) => isElement(n) && n.props['data-wt-time'] === true).length, 0, 'idle timer hidden when off');

  const idleOn = ui.ChatChip({
    model: { kind: 'idle', title: 'Idle', detail: '', time: '0:05', fraction: null, tone: 'ok', idleAnim: 'spinner', showIdleTimer: true, chipTimerSide: 'left', chipAnimSize: 32 }
  });
  assert.deepEqual(idleOn.props.children.map((c) => c.props.key), ['tone', 'title', 'time', 'spacer', 'ring', 'dismiss']);
  const sizedRing = findAll(idleOn, (n) => isElement(n) && n.props['data-wt-ring'] === true)[0];
  assert.equal(sizedRing.props.style.width, '32px');
  assert.match(sizedRing.props.dangerouslySetInnerHTML.__html, /data-size="32"/);

  // Per-element visibility toggles hide each individual chip element.
  const allHidden = ui.ChatChip({
    model: Object.assign({}, baseModel, {
      showChipDot: false,
      showChipStatus: false,
      showChipDetail: false,
      showChipAnim: false,
      showChipDismiss: false,
      showWaitingTimer: false
    })
  });
  assert.deepEqual(allHidden.props.children.map((c) => c.props.key), ['spacer']);
});

test('SettingsPage: hostile slot value never reaches markup', () => {
  const ui = makeUI();
  const settings = { slots: ['<img src=x onerror=alert(1)>', 'green', 'yellow', 'red'] };
  const tree = ui.SettingsPage({ settings, setSettings() {} });
  const serialized = JSON.stringify(tree);
  assert.equal(serialized.indexOf('onerror'), -1, 'no injected handler survives');
  assert.equal(serialized.indexOf('<img'), -1, 'no injected tag survives');
  assert.ok(serialized.indexOf('var(--ui-accent)') !== -1, 'bad value falls back to accent');

  const previewEl = findAll(tree, (n) => isElement(n) && n.props['data-wt-preview'] === true)[0];
  const ringEl = previewEl.props.children[0];
  const html = ringEl.type(ringEl.props).props.dangerouslySetInnerHTML.__html;
  assert.equal(html.indexOf('onerror'), -1);
  assert.equal(html.indexOf('<img'), -1);
  // Preview sits at 62% -> band 1 (75-50%) -> the untouched 'green' slot.
  assert.ok(html.indexOf('var(--ui-green)') !== -1);
});

test('SettingsPage: live previews for working, idle, and waiting animations plus overlay colours', () => {
  const animCore = Object.assign({}, CORE, {
    WORKING_ANIMS: {
      'marching-ring': { label: 'Marching Ring' },
      'spinner': { label: 'Spinner' },
      'orbit': { label: 'Orbit' },
      'dots-bands': { label: 'Particles: Wave Sphere' }
    },
    IDLE_ANIMS: {
      'none': { label: 'None (off)' },
      'marching-ring': { label: 'Marching Ring' },
      'spinner': { label: 'Spinner' },
      'orbit': { label: 'Orbit' },
      'dots-bands': { label: 'Particles: Wave Sphere' }
    },
    WAITING_ANIMS: {
      'fade-ring': { label: 'Fade Ring' },
      'pulse-track': { label: 'Pulse Track' },
      'orbit-track': { label: 'Orbit Track' }
    },
    DEFAULT_WORKING_ANIM: 'marching-ring',
    DEFAULT_IDLE_ANIM: 'none',
    DEFAULT_WAITING_ANIM: 'fade-ring',
    workingSvg(opts) {
      const o = opts || {};
      return '<svg data-kind="working" data-anim="' + o.anim + '" data-size="' + o.size + '" data-color="' + resolveColor(o.color) + '"></svg>';
    },
    waitingSvg(opts) {
      const o = opts || {};
      return '<svg data-kind="waiting" data-anim="' + o.anim + '" data-size="' + o.size +
        '" data-fraction="' + o.fraction + '"></svg>';
    }
  });
  const ui = makeUI({ CORE: animCore });
  const calls = [];
  const settings = {
    slots: ['accent', 'green', 'yellow', 'red'],
    workingAnim: 'spinner',
    workingColor: '#22cc88',
    idleAnim: 'dots-bands',
    idleColor: 'yellow',
    waitingAnim: 'pulse-track'
  };
  const tree = ui.SettingsPage({ settings, setSettings: (s) => calls.push(s) });

  const rows = findAll(tree, (n) => isElement(n) && n.props['data-wt-anim-selector'] !== undefined);
  assert.deepEqual(rows.map((r) => r.props['data-wt-anim-selector']), ['workingAnim', 'idleAnim', 'waitingAnim']);

  const parts = rows.map((row) => {
    const list = row.props.children;
    return {
      select: list.find((c) => isElement(c) && c.type === 'select'),
      preview: list.find((c) => isElement(c) && c.type === ui.AnimPreview)
    };
  });
  assert.ok(parts[0].select && parts[0].preview, 'working row has select + preview');
  assert.ok(parts[1].select && parts[1].preview, 'idle row has select + preview');
  assert.ok(parts[2].select && parts[2].preview, 'waiting row has select + preview');

  const workingEl = parts[0].preview.type(parts[0].preview.props);
  const idleEl = parts[1].preview.type(parts[1].preview.props);
  const waitingEl = parts[2].preview.type(parts[2].preview.props);
  assert.equal(workingEl.props['data-wt-anim-preview'], 'working');
  assert.equal(workingEl.props['data-wt-anim-name'], 'spinner');
  assert.match(workingEl.props.dangerouslySetInnerHTML.__html, /data-kind="working"/);
  assert.match(workingEl.props.dangerouslySetInnerHTML.__html, /data-anim="spinner"/);
  assert.match(workingEl.props.dangerouslySetInnerHTML.__html, /data-color="#22cc88"/);
  assert.match(workingEl.props.dangerouslySetInnerHTML.__html, /data-size="28"/);
  assert.equal(idleEl.props['data-wt-anim-preview'], 'idle');
  assert.equal(idleEl.props['data-wt-anim-name'], 'dots-bands');
  assert.match(idleEl.props.dangerouslySetInnerHTML.__html, /data-anim="dots-bands"/);
  assert.match(idleEl.props.dangerouslySetInnerHTML.__html, /data-color="var\(--ui-yellow\)"/);
  assert.equal(waitingEl.props['data-wt-anim-preview'], 'waiting');
  assert.equal(waitingEl.props['data-wt-anim-name'], 'pulse-track');
  assert.match(waitingEl.props.dangerouslySetInnerHTML.__html, /data-kind="waiting"/);
  assert.match(waitingEl.props.dangerouslySetInnerHTML.__html, /data-anim="pulse-track"/);

  // Overlay colour pickers expose accent colors + white and write workingColor/idleColor through setSettings.
  const workTok = findAll(tree, (n) => isElement(n) && n.props['data-wt-working-color-token'] === true)[0];
  const workHex = findAll(tree, (n) => isElement(n) && n.props['data-wt-working-color-hex'] === true)[0];
  const idleTok = findAll(tree, (n) => isElement(n) && n.props['data-wt-idle-color-token'] === true)[0];
  assert.ok(workTok && workHex && idleTok, 'working and idle overlay colour controls rendered');
  for (const sel of [workTok, idleTok]) {
    const vals = findAll(sel, byType('option')).map((o) => o.props.value);
    assert.ok(vals.includes('#0302f1') && vals.includes('#00f1f1') && vals.includes('#ffffff'), 'overlay select exposes accent colors + white');
  }
  workHex.props.onChange({ target: { value: '#4466ff' } });
  assert.equal(calls[0].workingColor, '#4466ff');
  idleTok.props.onChange({ target: { value: 'green' } });
  assert.equal(calls[1].idleColor, 'green');

  // The big 15s band preview follows the selected waiting animation too.
  const big = findAll(tree, (n) => isElement(n) && n.type === ui.AnimatedPreview)[0];
  assert.equal(big.props.waitingAnim, 'pulse-track');
  const bigEl = big.type(big.props);
  assert.match(bigEl.props.dangerouslySetInnerHTML.__html, /data-kind="waiting"[^>]*data-anim="pulse-track"|data-anim="pulse-track"/);

  // Changing a dropdown writes the picked animation through setSettings.
  parts[2].select.props.onChange({ target: { value: 'orbit-track' } });
  assert.equal(calls[2].waitingAnim, 'orbit-track');
  parts[0].select.props.onChange({ target: { value: 'bogus' } });
  assert.equal(calls[3].workingAnim, 'spinner', 'unknown selection keeps the current value');
  parts[1].select.props.onChange({ target: { value: 'none' } });
  assert.equal(calls[4].idleAnim, 'none');
});

test('SettingsPage: unknown animation settings fall back to the defaults in previews', () => {
  const animCore = Object.assign({}, CORE, {
    WORKING_ANIMS: { 'marching-ring': { label: 'Marching Ring' }, 'spinner': { label: 'Spinner' } },
    IDLE_ANIMS: { 'none': { label: 'None (off)' }, 'marching-ring': { label: 'Marching Ring' }, 'spinner': { label: 'Spinner' } },
    WAITING_ANIMS: { 'fade-ring': { label: 'Fade Ring' }, 'pulse-track': { label: 'Pulse Track' } },
    DEFAULT_WORKING_ANIM: 'marching-ring',
    DEFAULT_IDLE_ANIM: 'none',
    DEFAULT_WAITING_ANIM: 'fade-ring',
    workingSvg(opts) {
      return '<svg data-kind="working" data-anim="' + (opts || {}).anim + '"></svg>';
    },
    waitingSvg(opts) {
      return '<svg data-kind="waiting" data-anim="' + (opts || {}).anim + '"></svg>';
    }
  });
  const ui = makeUI({ CORE: animCore });
  const tree = ui.SettingsPage({
    settings: { slots: ['accent', 'green', 'yellow', 'red'], workingAnim: 'bogus', idleAnim: 'bogus', waitingAnim: null },
    setSettings() {}
  });
  const previews = findAll(tree, (n) => isElement(n) && n.type === ui.AnimPreview);
  assert.deepEqual(previews.map((p) => p.props.kind), ['send-working', 'working', 'idle', 'waiting']);
  assert.deepEqual(previews.map((p) => p.props.anim), ['none', 'marching-ring', 'none', 'fade-ring']);
  // Send-working and idle previews with 'none' render empty markup.
  const sendWorkRendered = previews[0].type(previews[0].props);
  assert.equal(sendWorkRendered.props.dangerouslySetInnerHTML.__html, '');
  const idleRendered = previews[2].type(previews[2].props);
  assert.equal(idleRendered.props.dangerouslySetInnerHTML.__html, '');
});

test('AnimPreview ticks the selected working and waiting animations and stops on cleanup', () => {
  const animCore = Object.assign({}, CORE, {
    WORKING_ANIMS: { 'marching-ring': { label: 'Marching Ring' }, 'spinner': { label: 'Spinner' } },
    WAITING_ANIMS: { 'fade-ring': { label: 'Fade Ring' }, 'pulse-track': { label: 'Pulse Track' } },
    DEFAULT_WORKING_ANIM: 'marching-ring',
    DEFAULT_WAITING_ANIM: 'fade-ring',
    workingSvg(opts) {
      const o = opts || {};
      return '<svg data-kind="working" data-anim="' + o.anim + '" data-phase="' + o.phase + '"></svg>';
    },
    waitingSvg(opts) {
      const o = opts || {};
      return '<svg data-kind="waiting" data-anim="' + o.anim + '" data-fraction="' + o.fraction +
        '" data-now="' + (o.nowMs === undefined || o.nowMs === null ? 'none' : 'set') + '"></svg>';
    }
  });
  let effectFn = null;
  const ui = makeUI({
    CORE: animCore,
    useRef(initial) { return { current: initial === undefined ? null : initial }; },
    useEffect(fn) { effectFn = fn; }
  });

  const saved = {
    document: globalThis.document,
    now: Date.now,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval
  };
  let nowMs = 0;
  let intervalFn = null;
  let intervalMs = null;
  try {
    globalThis.document = {};
    Date.now = () => nowMs;
    globalThis.setInterval = (fn, ms) => { intervalFn = fn; intervalMs = ms; return 111; };
    globalThis.clearInterval = () => {};

    const workEl = ui.AnimPreview({ kind: 'working', anim: 'spinner', slots: ['accent', 'green', 'yellow', 'red'] });
    const workRef = workEl.props.ref;
    workRef.current = { innerHTML: '' };
    const cleanupWork = effectFn();
    assert.equal(intervalMs, 100);
    assert.match(workRef.current.innerHTML, /data-kind="working"/);
    assert.match(workRef.current.innerHTML, /data-anim="spinner"/);
    assert.match(workRef.current.innerHTML, /data-phase="0"/);
    nowMs = 750;
    intervalFn();
    assert.match(workRef.current.innerHTML, /data-phase="0\.5"/);
    cleanupWork();
    const frozen = workRef.current.innerHTML;
    nowMs = 1200;
    intervalFn();
    assert.equal(workRef.current.innerHTML, frozen, 'working preview stops after cleanup');

    nowMs = 0;
    const waitEl = ui.AnimPreview({ kind: 'waiting', anim: 'pulse-track', slots: ['accent', 'green', 'yellow', 'red'] });
    const waitRef = waitEl.props.ref;
    waitRef.current = { innerHTML: '' };
    const cleanupWait = effectFn();
    assert.match(waitRef.current.innerHTML, /data-kind="waiting"/);
    assert.match(waitRef.current.innerHTML, /data-anim="pulse-track"/);
    assert.match(waitRef.current.innerHTML, /data-fraction="1"/);
    assert.match(waitRef.current.innerHTML, /data-now="set"/);
    nowMs = 7500;
    intervalFn();
    assert.match(waitRef.current.innerHTML, /data-fraction="0\.5"/);
    cleanupWait();
    const frozenWait = waitRef.current.innerHTML;
    nowMs = 9000;
    intervalFn();
    assert.equal(waitRef.current.innerHTML, frozenWait, 'waiting preview stops after cleanup');
  } finally {
    globalThis.document = saved.document;
    Date.now = saved.now;
    globalThis.setInterval = saved.setInterval;
    globalThis.clearInterval = saved.clearInterval;
  }
});

test('SettingsPage: ring around send has its own preset, colours and preview', () => {
  const ui = makeUI();
  const calls = [];
  const settings = {
    slots: ['green', 'yellow', 'yellow', 'red'],
    preset: 'three',
    sendSlots: ['#112233', 'accent', 'green', 'yellow'],
    sendPreset: 'solid',
    sendRing: true
  };
  const tree = ui.SettingsPage({ settings, setSettings: (s) => calls.push(s) });

  const section = findAll(tree, (n) => isElement(n) && n.props['data-wt-send-ring-section'] === true)[0];
  assert.ok(section, 'send ring section present');
  assert.equal(section.props['aria-disabled'], false);
  assert.equal(section.props['data-wt-send-ring-disabled'], false);
  assert.equal(section.props.style.opacity, 1);
  const switches = findAll(tree, (n) => isElement(n) && n.props.key === 'switches')[0];
  const switchChildren = switches.props.children;
  const sendRowAt = switchChildren.findIndex((c) => isElement(c) && c.props['data-wt-row'] === 'sendRing');
  assert.ok(sendRowAt !== -1, 'Ring around send switch present');
  assert.equal(switchChildren[sendRowAt + 1], section, 'send ring section sits directly below its toggle');
  const controls = findAll(tree, (n) => isElement(n) && n.props['data-wt-send-ring-controls'] === true)[0];
  assert.ok(controls);
  assert.equal(controls.props.style.display, 'flex');
  assert.equal(controls.props['aria-hidden'], false);

  const previewWrap = findAll(tree, (n) => isElement(n) && n.props['data-wt-send-preview'] === true)[0];
  assert.ok(previewWrap, 'send ring preview present');
  const previewEl = previewWrap.props.children[0];
  assert.equal(previewEl.type, ui.SendRingPreview, 'send ring preview is the animated component');
  assert.deepEqual(previewEl.props.slots, ['#112233', 'accent', 'green', 'yellow']);
  const realNow = Date.now;
  let renderedPreview;
  Date.now = () => 0;
  try { renderedPreview = previewEl.type(previewEl.props); } finally { Date.now = realNow; }
  const ringLayer = findAll(renderedPreview, (n) => isElement(n) && n.props['data-wt-send-ring-layer'] === true)[0];
  const previewHtml = ringLayer.props.dangerouslySetInnerHTML.__html;
  assert.ok(previewHtml.indexOf('<svg') === 0);
  assert.match(previewHtml, /data-size="38"/);
  assert.ok(previewHtml.indexOf('#112233') !== -1, 'preview uses the send ring slot 0');
  assert.equal(previewHtml.indexOf('var(--ui-green)'), -1, 'waiting ring slot 0 is not used');

  // Preset buttons only touch sendPreset/sendSlots (including Custom).
  const sendPresets = findAll(tree, (n) => isElement(n) && n.props['data-wt-send-preset'] !== undefined);
  assert.deepEqual(sendPresets.map((b) => b.props['data-wt-send-preset']), ['solid', 'two', 'three', 'four', 'custom']);
  assert.equal(sendPresets[0].props['aria-pressed'], true);
  sendPresets[1].props.onClick();
  assert.equal(calls[0].sendPreset, 'two');
  assert.deepEqual(calls[0].sendSlots, ['accent', 'accent', 'accent', 'red']);
  assert.deepEqual(calls[0].slots, settings.slots, 'waiting slots untouched');
  assert.equal(calls[0].preset, 'three', 'waiting preset untouched');

  // Send token select writes sendSlots and automatically switches sendPreset to custom.
  const sendToken2 = findAll(tree, (n) => isElement(n) && n.props['data-wt-send-token'] === 2)[0];
  sendToken2.props.onChange({ target: { value: 'red' } });
  assert.deepEqual(calls[1].sendSlots, ['#112233', 'accent', 'red', 'yellow']);
  assert.equal(calls[1].sendPreset, 'custom');
  assert.deepEqual(calls[1].slots, settings.slots);

  // Send hex input writes sendSlots and automatically switches sendPreset to custom.
  const sendHex0 = findAll(tree, (n) => isElement(n) && n.props['data-wt-send-hex'] === 0)[0];
  sendHex0.props.onChange({ target: { value: '#abcdef' } });
  assert.deepEqual(calls[2].sendSlots, ['#abcdef', 'accent', 'green', 'yellow']);
  assert.equal(calls[2].sendPreset, 'custom');
  assert.deepEqual(calls[2].slots, settings.slots);

  // Waiting ring preset edits leave the send ring alone.
  const waitPreset = findAll(tree, (n) => isElement(n) && n.props['data-wt-preset'] !== undefined)[0];
  waitPreset.props.onClick();
  assert.equal(calls[3].preset, 'solid');
  assert.deepEqual(calls[3].slots, ['accent', 'accent', 'accent', 'accent']);
  assert.equal(calls[3].sendPreset, settings.sendPreset);
  assert.deepEqual(calls[3].sendSlots, settings.sendSlots);

  // Working ring selector lives inside Ring around send, defaults to 'none',
  // offers only ring-only options, and writes sendWorkingAnim through setSettings.
  const sendWorkSel = findAll(controls, (n) => isElement(n) && n.props['data-wt-send-working-anim'] === true)[0];
  assert.ok(sendWorkSel, 'working ring selector present inside send ring controls');
  assert.equal(sendWorkSel.props.value, 'none');
  assert.deepEqual(
    findAll(sendWorkSel, byType('option')).map((o) => o.props.value),
    ['none', 'marching-ring', 'spinner', 'orbit', 'pulse-ring']
  );
  sendWorkSel.props.onChange({ target: { value: 'spinner' } });
  assert.equal(calls[calls.length - 1].sendWorkingAnim, 'spinner');
  assert.deepEqual(calls[calls.length - 1].slots, settings.slots, 'waiting slots untouched');
});

test('SettingsPage: ring around send section collapses and greys out when disabled', () => {
  const ui = makeUI();
  const base = {
    slots: ['accent', 'green', 'yellow', 'red'],
    sendSlots: ['accent', 'green', 'yellow', 'red'],
    preset: 'four',
    sendPreset: 'four'
  };

  const offTree = ui.SettingsPage({ settings: Object.assign({}, base, { sendRing: false }), setSettings() {} });
  const offSection = findAll(offTree, (n) => isElement(n) && n.props['data-wt-send-ring-section'] === true)[0];
  assert.equal(offSection.props['aria-disabled'], true);
  assert.equal(offSection.props['data-wt-send-ring-disabled'], true);
  assert.equal(offSection.props.style.opacity, 0.45, 'section is greyed out');
  const offControls = findAll(offTree, (n) => isElement(n) && n.props['data-wt-send-ring-controls'] === true)[0];
  assert.equal(offControls.props.style.display, 'none', 'controls are collapsed');
  assert.equal(offControls.props.style.pointerEvents, 'none');
  assert.equal(offControls.props['aria-hidden'], true);
  assert.equal(offControls.props['data-wt-collapsed'], true);
  const hint = findAll(offTree, (n) => isElement(n) && n.props['data-wt-send-ring-hint'] === true);
  assert.equal(hint.length, 1);
  assert.match(allText(hint[0]), /Disabled/);
  // The waiting ring preview/controls stay visible.
  assert.equal(findAll(offTree, (n) => isElement(n) && n.props['data-wt-preview'] === true).length, 1);

  const onTree = ui.SettingsPage({ settings: Object.assign({}, base, { sendRing: true }), setSettings() {} });
  const onSection = findAll(onTree, (n) => isElement(n) && n.props['data-wt-send-ring-section'] === true)[0];
  assert.equal(onSection.props['aria-disabled'], false);
  assert.equal(onSection.props.style.opacity, 1);
  const onControls = findAll(onTree, (n) => isElement(n) && n.props['data-wt-send-ring-controls'] === true)[0];
  assert.equal(onControls.props.style.display, 'flex');
  assert.equal(onControls.props['aria-hidden'], false);
  assert.equal(findAll(onTree, (n) => isElement(n) && n.props['data-wt-send-ring-hint'] === true).length, 0);
});

test('SendRingPreview loops 1 -> 0 over 15s with send-ring slots and stops on cleanup', () => {
  let effectFn = null;
  const ui = makeUI({
    useRef(initial) { return { current: initial === undefined ? null : initial }; },
    useEffect(fn) { effectFn = fn; }
  });
  const saved = {
    document: globalThis.document,
    now: Date.now,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval
  };
  let nowMs = 0;
  let intervalFn = null;
  let intervalMs = null;
  try {
    globalThis.document = {};
    Date.now = () => nowMs;
    globalThis.setInterval = (fn, ms) => { intervalFn = fn; intervalMs = ms; return 222; };
    globalThis.clearInterval = () => {};

    const el = ui.SendRingPreview({
      slots: ['#112233', 'green', 'yellow', 'red'],
      waitingAnim: 'fade-ring'
    });
    const ringLayer = findAll(el, (n) => isElement(n) && n.props['data-wt-send-ring-layer'] === true)[0];
    const ringRef = ringLayer.props.ref;
    ringRef.current = { innerHTML: '' };
    const cleanup = effectFn();
    assert.equal(intervalMs, 100);
    assert.match(ringRef.current.innerHTML, /data-size="38"/);
    assert.match(ringRef.current.innerHTML, /data-fraction="1"/);
    assert.ok(ringRef.current.innerHTML.indexOf('#112233') !== -1);

    nowMs = 7500;
    intervalFn();
    assert.match(ringRef.current.innerHTML, /data-fraction="0\.5"/);
    assert.ok(ringRef.current.innerHTML.indexOf('var(--ui-yellow)') !== -1, 'band 2 uses send slot 2');

    nowMs = 15000;
    intervalFn();
    assert.match(ringRef.current.innerHTML, /data-fraction="1"/, 'wraps to full');

    cleanup();
    const frozen = ringRef.current.innerHTML;
    nowMs = 22500;
    intervalFn();
    assert.equal(ringRef.current.innerHTML, frozen, 'no ticks after cleanup');
  } finally {
    globalThis.document = saved.document;
    Date.now = saved.now;
    globalThis.setInterval = saved.setInterval;
    globalThis.clearInterval = saved.clearInterval;
  }
});

test('AnimatedPreview loops fraction 1 -> 0 over 15s and stops on cleanup', () => {
  const refs = [];
  let effectFn = null;
  const ui = makeUI({
    useRef(initial) {
      const ref = { current: initial === undefined ? null : initial };
      refs.push(ref);
      return ref;
    },
    useEffect(fn) { effectFn = fn; },
  });

  const saved = {
    document: globalThis.document,
    now: Date.now,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  };
  let nowMs = 0;
  let intervalFn = null;
  let intervalMs = null;
  try {
    globalThis.document = {};
    Date.now = () => nowMs;
    globalThis.setInterval = (fn, ms) => { intervalFn = fn; intervalMs = ms; return 4242; };
    globalThis.clearInterval = () => {};

    const el = ui.AnimatedPreview({ slots: ['accent', 'green', 'yellow', 'red'] });
    const spanRef = el.props.ref;
    spanRef.current = { innerHTML: '' };

    const cleanup = effectFn();
    assert.equal(intervalMs, 100);
    assert.equal(typeof intervalFn, 'function');
    assert.ok(spanRef.current.innerHTML.indexOf('data-fraction="1"') !== -1, 'loop starts full');

    nowMs = 7500;
    intervalFn();
    assert.ok(spanRef.current.innerHTML.indexOf('data-fraction="0.5"') !== -1, 'half-way at 7.5s');

    nowMs = 14997;
    intervalFn();
    assert.match(spanRef.current.innerHTML, /data-fraction="0\.000[0-9]/, 'nearly empty at 15s');

    nowMs = 15000;
    intervalFn();
    assert.ok(spanRef.current.innerHTML.indexOf('data-fraction="1"') !== -1, 'wraps to full');

    cleanup();
    const frozen = spanRef.current.innerHTML;
    nowMs = 22500;
    intervalFn();
    assert.equal(spanRef.current.innerHTML, frozen, 'no ticks after cleanup');
  } finally {
    globalThis.document = saved.document;
    Date.now = saved.now;
    globalThis.setInterval = saved.setInterval;
    globalThis.clearInterval = saved.clearInterval;
  }
});

test('ChatChip: time, truncated detail, tone dot, dismiss', () => {
  const ui = makeUI();
  let dismissed = 0;
  const model = {
    title: 'Approval needed',
    detail: 'run npm publish --access public',
    time: '0:42',
    fraction: 0.5,
    tone: 'warn',
    slots: ['accent', 'green', 'yellow', 'red'],
    onDismiss: () => { dismissed += 1; }
  };
  const tree = ui.ChatChip({ model });

  assert.equal(tree.props['data-wt-chip'], 'hermes-timeout-meter');
  assert.equal(tree.props.style.display, 'flex');
  assert.equal(tree.props.style.overflow, 'hidden');
  const text = allText(tree);
  assert.ok(text.indexOf('0:42') !== -1, 'mono time string rendered');
  assert.ok(text.indexOf('Approval needed') !== -1);
  assert.ok(text.indexOf('run npm publish --access public') !== -1);

  const detail = findAll(tree, (n) => isElement(n) && n.props['data-wt-detail'] === true)[0];
  assert.equal(detail.props.style.overflow, 'hidden');
  assert.equal(detail.props.style.textOverflow, 'ellipsis');
  assert.equal(detail.props.style.whiteSpace, 'nowrap');
  assert.equal(detail.props.style.minWidth, 0);
  assert.equal(detail.props.style.flex, '1 1 auto');

  const dot = findAll(tree, (n) => isElement(n) && n.props['data-wt-tone'] === 'warn')[0];
  assert.equal(dot.props.style.background, 'var(--ui-yellow)');

  const dismiss = findAll(tree, (n) => isElement(n) && n.props['data-wt-dismiss'] === true)[0];
  assert.equal(allText(dismiss), '\u00d7');
  dismiss.props.onClick({});
  assert.equal(dismissed, 1);
});

test('ChatChip: no raw hex in props; band colour actually reaches the ring', () => {
  const ui = makeUI();
  const tree = ui.ChatChip({
    model: { title: 'Waiting on you', detail: 'pick a file', time: '1:05', fraction: 0.5, tone: 'warn', slots: ['accent', 'green', 'yellow', 'red'] }
  });
  const serialized = JSON.stringify(tree.props);
  assert.equal(HEX_RE.test(serialized), false, 'no literal hex colour in chip props');

  const ring = findAll(tree, (n) => isElement(n) && n.props['data-wt-ring'] === true)[0];
  const html = ring.props.dangerouslySetInnerHTML.__html;
  assert.match(html, /data-size="18"/, 'mini ring is 18px');
  assert.ok(html.indexOf('var(--ui-yellow)') !== -1, 'band 2 colour resolved inside ringSvg');
});

test('ChatChip: honours the host model shape (model.color, no slots)', () => {
  const ui = makeUI();
  // This is exactly what host.buildModel() produces.
  const model = {
    title: 'Waiting on you',
    detail: 'password prompt',
    time: 'waiting 0:07',
    fraction: 0.9,
    tone: 'ok',
    kind: 'generic',
    startedAt: 0,
    endsAt: null,
    reason: '',
    color: 'red',
    source: 'poll',
    onDismiss: () => {}
  };
  const tree = ui.ChatChip({ model });
  const ring = findAll(tree, (n) => isElement(n) && n.props['data-wt-ring'] === true)[0];
  const html = ring.props.dangerouslySetInnerHTML.__html;
  assert.ok(html.indexOf('var(--ui-red)') !== -1, 'host-supplied band colour wins over defaults');
  assert.equal(JSON.stringify(tree.props).indexOf('#'), -1, 'still no literal hex');
});

test('SettingsPage: Test button drives the host preview hook', () => {
  const ui = makeUI();
  const seen = [];
  const tree = ui.SettingsPage({
    settings: { slots: ['accent', 'green', 'yellow', 'red'] },
    setSettings() {},
    preview: (seconds) => seen.push(seconds)
  });
  const test30 = findAll(tree, (n) => isElement(n) && n.props['data-wt-test'] !== undefined)[0];
  test30.props.onClick();
  assert.deepEqual(seen, [15], 'preview(15) is called');
});

test('SettingsPage: clarify timeout shows the Hermes value read-only, with directions and actions', () => {
  const ui = makeUI();
  const copies = [];
  const refreshes = [];
  const tree = ui.SettingsPage({
    settings: { slots: ['accent', 'green', 'yellow', 'red'], timeoutSec: 600 },
    setSettings() {},
    clarifyTimeout: 900,
    clarifyStatus: { state: 'copied', message: 'Copied: hermes config set agent.clarify_timeout 900' },
    onCopyClarifyCommand: () => copies.push(true),
    onRefreshClarifyTimeout: () => refreshes.push(true),
  });
  const value = findAll(tree, (n) => isElement(n) && n.props['data-wt-clarify-timeout-value'] !== undefined)[0];
  assert.ok(value, 'clarify timeout value renders');
  assert.equal(value.props.children, '900s', 'the Hermes config value is displayed');
  assert.equal(value.props['aria-label'], 'Clarify timeout in seconds (agent.clarify_timeout)');

  const labels = findAll(tree, (n) => isElement(n) && n.type === 'span' && n.props.children === 'Clarify timeout');
  assert.equal(labels.length, 1, 'labelled as the clarify timeout');

  const effective = findAll(tree, (n) => isElement(n) && n.props['data-wt-clarify-effective'] !== undefined)[0];
  assert.match(effective.props.children, /Read from Hermes config/);

  const directions = findAll(tree, (n) => isElement(n) && n.props['data-wt-clarify-directions'] !== undefined)[0];
  assert.match(directions.props.children, /hermes config set agent\.clarify_timeout <seconds>/);
  assert.match(directions.props.children, /only reads the value; it never writes Hermes config/);

  const status = findAll(tree, (n) => isElement(n) && n.props['data-wt-clarify-status'] !== undefined)[0];
  assert.equal(status.props['data-wt-clarify-status'], 'copied');
  assert.match(status.props.children, /Copied: hermes config set/);

  const copyBtn = findAll(tree, (n) => isElement(n) && n.props['data-wt-clarify-copy'] !== undefined)[0];
  copyBtn.props.onClick();
  assert.deepEqual(copies, [true], 'Copy command asks the host to copy, never to write config');

  const refreshBtn = findAll(tree, (n) => isElement(n) && n.props['data-wt-clarify-refresh'] !== undefined)[0];
  refreshBtn.props.onClick();
  assert.deepEqual(refreshes, [true], 'Refresh asks the host to re-read Hermes config');
});

test('SettingsPage: clarify timeout without a config read shows the local fallback honestly', () => {
  const ui = makeUI();
  const tree = ui.SettingsPage({
    settings: { slots: ['accent', 'green', 'yellow', 'red'], timeoutSec: 600 },
    setSettings() {},
  });
  const value = findAll(tree, (n) => isElement(n) && n.props['data-wt-clarify-timeout-value'] !== undefined)[0];
  assert.equal(value.props.children, '600s', 'falls back to the stored fade duration');
  const effective = findAll(tree, (n) => isElement(n) && n.props['data-wt-clarify-effective'] !== undefined)[0];
  assert.match(effective.props.children, /not read yet.*600s/);

  // No live wait: no chip on the settings page.
  assert.equal(findAll(tree, (n) => isElement(n) && n.props['data-wt-chip'] !== undefined).length, 0);

  // A live wait (e.g. from the Test button) renders its chip right here, since
  // the composer is not on screen while Settings is open.
  const previewModel = {
    title: 'Waiting on you',
    detail: 'Preview wait',
    time: '0:30',
    fraction: 1,
    tone: 'ok',
    color: 'accent',
    onDismiss() {},
  };
  const withWait = ui.SettingsPage({
    settings: { slots: ['accent', 'green', 'yellow', 'red'], timeoutSec: 600 },
    setSettings() {},
    previewModel,
  });
  const chipEls = findAll(withWait, (n) => isElement(n) && n.type === ui.ChatChip);
  assert.equal(chipEls.length, 1, 'the active-wait chip renders on the settings page');
  assert.equal(chipEls[0].props.model, previewModel);
  const renderedChip = chipEls[0].type(chipEls[0].props);
  const chips = findAll(renderedChip, (n) => isElement(n) && n.props['data-wt-chip'] !== undefined);
  assert.equal(chips.length, 1, 'the chip itself renders with the preview model');
  const times = findAll(renderedChip, (n) => isElement(n) && n.props['data-wt-time'] !== undefined);
  assert.equal(times[0].props.children, '0:30');
});

test('ChatChip: null model renders nothing', () => {
  const ui = makeUI();
  assert.equal(ui.ChatChip({ model: null }), null);
  assert.equal(ui.ChatChip({}), null);
});

test('SendRing: returns nothing without a model or without a document', () => {
  const ui = makeUI();
  assert.equal(ui.SendRing({ model: null }), null);
  // Node has no `document`; the contract requires an empty render there too.
  assert.equal(typeof document, 'undefined');
  assert.equal(ui.SendRing({ model: { fraction: 0.8, slots: ['accent', 'green', 'yellow', 'red'] } }), null);
});

test('ChatChip: animates waiting track animations (pulse-track / orbit-track) with clock phase', () => {
  const ui = makeUI();
  const tree = ui.ChatChip({
    model: {
      kind: 'clarify',
      title: 'Waiting on you',
      detail: 'Approve?',
      time: '1:00',
      fraction: 0.6,
      tone: 'ok',
      color: 'green',
      waitingAnim: 'pulse-track'
    }
  });
  const ring = findAll(tree, (n) => isElement(n) && n.props['data-wt-ring'] === true)[0];
  const html = ring.props.dangerouslySetInnerHTML.__html;
  assert.match(html, /data-kind="waiting"/);
  assert.match(html, /data-anim="pulse-track"/);
  assert.match(html, /data-now="set"/, 'ChatChip must phase-drive waiting track animations');
});

test('STYLE: march keyframes, stroke transition, reduced-motion, scoped selectors, no core data-slot selectors', () => {
  const ui = makeUI();
  const style = ui.STYLE();
  assert.equal(style.type, 'style');
  const css = style.props.dangerouslySetInnerHTML.__html;
  assert.ok(css.indexOf('@keyframes wt-march') !== -1, 'keyframe name present');
  assert.ok(css.indexOf('transition: stroke 600ms ease') !== -1, 'stroke transition present');
  assert.ok(css.indexOf('transition:color 600ms ease') !== -1, 'persistent wrapper color transition present');
  assert.ok(css.indexOf('circle[data-wt-arc="1"]{stroke:currentColor}') !== -1, 'arc inherits smooth currentColor');
  assert.equal(css.indexOf('data-slot'), -1, 'no core app markup selectors (catalog rule 8)');
  assert.equal(/^\.wt-/m.test(css), false, 'no unscoped global .wt-* class selectors');
  assert.match(css, /prefers-reduced-motion/);
  assert.ok(css.indexOf('.wt-spin') !== -1 && css.indexOf('.wt-otrack') !== -1, 'reduced-motion covers all animation classes');
});

test('SendRing: measures the submit button, paints a ring anchored to itself, cleans up', () => {
  // Minimal fake DOM. ref #1 = anchor, #2 = overlay, #3 = live values; the
  // stub useRef seeds them in call order so the effect sees a mounted anchor.
  const overlay = { style: {}, innerHTML: '' };
  const button = Object.freeze({
    getBoundingClientRect: () => ({ left: 100, top: 200, width: 30, height: 30 })
  });
  const anchor = {
    // The overlay is positioned relative to this anchor, so the fake needs a rect.
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    parentElement: { querySelector: (sel) => (sel === 'button[type="submit"]' ? button : null) }
  };

  const refs = [];
  let effectRun = null;
  let cleanup = null;
  let scheduled = null;
  const listeners = [];
  let observed = null;

  const fakeWindow = {
    requestAnimationFrame(fn) { scheduled = fn; return 7; },
    cancelAnimationFrame() {},
    addEventListener(type) { listeners.push(type); },
    removeEventListener() {},
    ResizeObserver: function ResizeObserver(cb) { this.cb = cb; this.observe = (el) => { observed = el; }; this.disconnect = () => { observed = null; }; }
  };

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = fakeWindow;
  globalThis.document = {};

  const ui = WT_UI.create({
    jsx,
    CORE,
    useRef(initial) {
      const ref = { current: refs.length === 0 ? anchor : (refs.length === 1 ? overlay : (initial === undefined ? null : initial)) };
      refs.push(ref);
      return ref;
    },
    useEffect(fn) { effectRun = fn; cleanup = fn(); },
    useState: (v) => [v, () => {}],
    useMemo: (fn) => fn()
  });

  try {
    const tree = ui.SendRing({
      model: {
        fraction: 0.5,
        slots: ['accent', 'green', 'yellow', 'red'],
        color: 'green',
        sendColor: 'red',
        waitingAnim: 'pulse-track'
      }
    });
    assert.ok(tree);
    assert.equal(typeof effectRun, 'function', 'effect mounted');
    assert.equal(observed, anchor.parentElement, 'ResizeObserver watches the composer actions row (parentElement)');
    assert.equal(scheduled !== null, true, 'rAF loop started');

    // First tick measures and paints: size = button height + 6.
    scheduled(1000);
    assert.ok(overlay.innerHTML.indexOf('<svg') === 0, 'ring markup written into the overlay');
    assert.match(overlay.innerHTML, /data-size="36"/);
    assert.match(overlay.innerHTML, /data-kind="waiting"/, 'waiting track animation selected');
    assert.match(overlay.innerHTML, /data-anim="pulse-track"/, 'send ring uses the waiting animation');
    assert.ok(overlay.innerHTML.indexOf('var(--ui-red)') !== -1, 'send ring uses sendColor');
    assert.equal(overlay.innerHTML.indexOf('var(--ui-green)'), -1, 'waiting-ring color is not used');
    assert.equal(overlay.style.width, '36px');
    assert.equal(overlay.style.height, '36px');
    assert.equal(overlay.style.opacity, '1');
    assert.equal(overlay.style.transform, 'translate(97px,197px)');
    assert.equal(overlay.style.position, undefined, 'position comes from the React style prop, not mutation');

    // Throttled to ~10fps: a tick 20ms later must not repaint.
    overlay.innerHTML = 'sentinel';
    scheduled(1020);
    assert.equal(overlay.innerHTML, 'sentinel', 'paint is throttled to ~10fps');

    // Portal UI fallback: Stop / Talk buttons are type="button" (no submit button present).
    const portalStop = Object.freeze({
      getBoundingClientRect: () => ({ left: 120, top: 210, width: 36, height: 36 })
    });
    const portalAnchor = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
      parentElement: {
        querySelector: (sel) => (sel.indexOf('portal-composer-stop') !== -1 ? portalStop : null)
      }
    };
    refs[0].current = portalAnchor;
    scheduled(1500);
    assert.match(overlay.innerHTML, /data-size="42"/, 'Portal 36px primary button gets 42px ring');
    assert.equal(overlay.style.opacity, '1');
    assert.equal(overlay.style.transform, 'translate(117px,207px)');

    // Button gone -> nothing visible.
    const goneAnchor = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
      parentElement: { querySelector: () => null }
    };
    refs[0].current = goneAnchor;
    scheduled(2000);
    assert.equal(overlay.style.opacity, '0');
    assert.equal(overlay.innerHTML, '');

    // Button returns with the exact same SVG (e.g. expired wait or slow countdown):
    // hide() must have reset lastSvg so the ring repaints instead of staying blank.
    refs[0].current = portalAnchor;
    scheduled(2300);
    assert.equal(overlay.style.opacity, '1');
    assert.ok(overlay.innerHTML.indexOf('<svg') === 0, 'ring repaints after transient button miss');
    assert.equal(overlay.style.color, 'var(--ui-red)', 'persistent overlay tracks resolved ring color');

    cleanup();
    assert.equal(observed, null, 'ResizeObserver disconnected');

    // Idle models never render or start an effect on the send button (even with an idleAnim set).
    assert.equal(
      ui.SendRing({ model: { kind: 'idle', fraction: null, idleAnim: 'orb-flare', idleColor: '#aa66ff' } }),
      null,
      'SendRing returns null while idle'
    );
    assert.equal(cleanup, undefined, 'idle SendRing does not start rAF/ResizeObserver effect');

    // Working (busy) models stay hidden by default (sendWorkingAnim: 'none') and reject non-ring anims.
    assert.equal(
      ui.SendRing({ model: { kind: 'busy', fraction: null, workingAnim: 'orb-flare', sendWorkingAnim: 'none' } }),
      null,
      'SendRing returns null while working when sendWorkingAnim is none'
    );
    assert.equal(
      ui.SendRing({ model: { kind: 'busy', fraction: null, workingAnim: 'orb-flare', sendWorkingAnim: 'orb-flare' } }),
      null,
      'SendRing rejects non-ring working animations'
    );

    // Working (busy) model with a chosen hollow ring animation paints that ring around the stop button.
    refs.length = 0;
    let busyCleanup = null;
    const busyOverlay = { style: {}, innerHTML: '' };
    const busyUi = WT_UI.create({
      jsx,
      CORE,
      useRef(initial) {
        const ref = { current: refs.length === 0 ? portalAnchor : (refs.length === 1 ? busyOverlay : (initial === undefined ? null : initial)) };
        refs.push(ref);
        return ref;
      },
      useEffect(fn) { busyCleanup = fn(); },
      useState: (v) => [v, () => {}],
      useMemo: (fn) => fn()
    });
    const busyTree = busyUi.SendRing({
      model: {
        kind: 'busy',
        fraction: null,
        workingAnim: 'orb-flare',
        workingColor: '#3388ff',
        sendWorkingAnim: 'spinner'
      }
    });
    assert.ok(busyTree, 'SendRing renders when sendWorkingAnim is enabled');
    scheduled(2500);
    assert.match(busyOverlay.innerHTML, /data-kind="working"/);
    assert.match(busyOverlay.innerHTML, /data-anim="spinner"/, 'uses sendWorkingAnim instead of chip workingAnim');
    assert.ok(busyOverlay.innerHTML.indexOf('#3388ff') !== -1, 'uses workingColor');
    busyCleanup();
    assert.equal(observed, null, 'busy ResizeObserver disconnected');
  } finally {
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
  }
});

test('ChatChip: unlimited wait uses marching ring and waiting color, not workingAnim/workingColor', () => {
  const ui = makeUI();
  const tree = ui.ChatChip({
    model: {
      kind: 'approval',
      title: 'Approval needed',
      detail: 'rm -rf dist',
      time: 'waiting 0:12',
      fraction: null,
      tone: 'ok',
      color: 'green',
      workingAnim: 'orb-flare',
      workingColor: '#ff00ff'
    }
  });
  const ring = findAll(tree, (n) => isElement(n) && n.props['data-wt-ring'] === true)[0];
  const html = ring.props.dangerouslySetInnerHTML.__html;
  assert.equal(html.indexOf('data-anim="orb-flare"'), -1, 'unlimited approval does not render workingAnim');
  assert.ok(html.indexOf('var(--ui-green)') !== -1, 'unlimited approval uses waiting color, not workingColor');
  assert.equal(ring.props.style.color, 'var(--ui-green)');
});

test('prefers-reduced-motion freezes phase-driven working and waiting track animations', () => {
  const prevWin = globalThis.window;
  let capturedWorking = null;
  let capturedWaiting = null;
  const ui = makeUI({
    CORE: Object.assign({}, CORE, {
      workingSvg(opts) {
        capturedWorking = opts;
        return '<svg data-kind="working"></svg>';
      },
      waitingSvg(opts) {
        capturedWaiting = opts;
        return '<svg data-kind="waiting"></svg>';
      }
    })
  });
  globalThis.window = {
    matchMedia: (q) => ({ matches: q === '(prefers-reduced-motion: reduce)' })
  };
  try {
    ui.ChatChip({
      model: { kind: 'busy', title: 'Working', time: '0:05', fraction: null, workingAnim: 'spinner', workingColor: 'accent' }
    });
    assert.equal(capturedWorking.phase, 0, 'working phase frozen at 0 under reduced motion');
    assert.equal(capturedWorking.animate, false, 'working animate disabled under reduced motion');

    ui.ChatChip({
      model: { kind: 'clarify', title: 'Waiting on you', time: '1:00', fraction: 0.5, color: 'yellow', waitingAnim: 'pulse-track' }
    });
    assert.equal(capturedWaiting.nowMs, null, 'waiting track clock disabled under reduced motion');
    assert.equal(capturedWaiting.animate, false, 'waiting track animate disabled under reduced motion');
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('SendRingPreview and AnimPreview pause their intervals when paused', () => {
  let effectFn = null;
  const ui = makeUI({
    useRef(initial) { return { current: initial === undefined ? null : initial }; },
    useEffect(fn) { effectFn = fn; }
  });
  const savedDoc = globalThis.document;
  const savedSetInterval = globalThis.setInterval;
  let startedIntervals = 0;
  try {
    globalThis.document = {};
    globalThis.setInterval = () => { startedIntervals += 1; return 1; };

    ui.SendRingPreview({ slots: ['accent', 'green', 'yellow', 'red'], paused: true });
    effectFn();
    ui.AnimPreview({ kind: 'idle', anim: 'none', slots: ['accent', 'green', 'yellow', 'red'], paused: true });
    effectFn();
    assert.equal(startedIntervals, 0, 'paused previews must not start intervals');
  } finally {
    globalThis.document = savedDoc;
    globalThis.setInterval = savedSetInterval;
  }
});

test('hooks are only the injected ones (no react import, components are plain functions)', () => {
  const ui = makeUI();
  assert.equal(typeof ui.SettingsPage, 'function');
  assert.equal(typeof ui.ChatChip, 'function');
  assert.equal(typeof ui.SendRing, 'function');
  assert.equal(typeof ui.STYLE, 'function');
  // SettingsPage + ChatChip are pure: no hook usage at all.
  const before = Object.assign({}, hookCalls);
  ui.SettingsPage({ settings: {}, setSettings() {} });
  ui.ChatChip({ model: { time: '0:10', fraction: 0.9 } });
  assert.deepEqual(hookCalls, before);

  const withDocument = makeUI({
    useState: (v) => [v, () => {}],
    useRef: (v) => ({ current: v === undefined ? null : v }),
    useEffect: (fn) => { assert.equal(typeof fn, 'function'); }
  });
  const globalDoc = globalThis.document;
  globalThis.document = { querySelector() { return null; } };
  try {
    const tree = withDocument.SendRing({ model: { fraction: 0.4, slots: ['accent', 'green', 'yellow', 'red'] } });
    assert.ok(tree, 'anchor renders when a document exists');
    assert.equal(tree.type, 'span');
    assert.equal(tree.props['data-wt-anchor'], 'hermes-timeout-meter');
    const overlay = tree.props.children;
    assert.equal(overlay.props.style.position, 'absolute');
    assert.equal(overlay.props.style.pointerEvents, 'none');
    assert.ok(overlay.props.style.zIndex > 0 && overlay.props.style.zIndex < 10, 'modest z-index');
    assert.equal(typeof overlay.props.ref, 'object', 'overlay ref for imperative painting');
  } finally {
    if (globalDoc === undefined) delete globalThis.document;
    else globalThis.document = globalDoc;
  }
});
