// Integration test for WT_HOST: build the bundle, load it through the stub loader,
// then drive register(ctx) with a mock ctx/host and a fake clock.
//
//   node build.mjs && node --test harness/integration.test.mjs
//
// When src/core.js and src/ui.js are absent (peer agents still working), this test
// builds a fixture-backed bundle into harness/.build/ and says so, so host wiring is
// still fully exercised without touching another agent's files.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { register as registerLoader } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
const REAL_CORE = join(ROOT, 'src', 'core.js');
const REAL_UI = join(ROOT, 'src', 'ui.js');
const havePeers = existsSync(REAL_CORE) && existsSync(REAL_UI);
const bundlePath = havePeers ? join(ROOT, 'desktop', 'plugin.js') : join(HERE, '.build', 'plugin.js');

const buildArgs = havePeers ? ['build.mjs'] : ['build.mjs', '--fixtures'];
execFileSync(process.execPath, buildArgs, { cwd: ROOT, stdio: 'pipe' });

registerLoader('./hooks.mjs', import.meta.url);

const plugin = (await import(pathToFileURL(bundlePath).href)).default;

test('bundle shape and register defaults', async (t) => {
  t.diagnostic(`bundle: ${bundlePath}${havePeers ? '' : ' (peer src/core.js|src/ui.js absent -> fixtures)'}`);
  assert.equal(plugin.id, 'hermes-timeout-meter');
  assert.equal(plugin.name, 'Hermes Timeout Meter');
  assert.equal(typeof plugin.register, 'function');

  const { env, inst } = await startEnv();
  assert.equal(typeof inst.start, 'function');
  assert.equal(typeof inst.stop, 'function');
  assert.equal(typeof inst.__test, 'object', 'host must expose __test for the harness');
  assert.equal(typeof inst.start, 'function', 'register() returns the live instance');
  assert.equal(env.ctx.waitTimer, undefined, 'register() must not write onto the host ctx');

  const regs = [...env.registrations.values()];
  const areaOf = (area) => regs.filter((r) => r.area === area);

  assert.equal(areaOf('composer.top').length, 1, 'one chatChip contribution');
  assert.equal(areaOf('composer.actions').length, 1, 'one sendRing contribution');
  assert.equal(env.pages.length, 1, 'one settings page');
  assert.equal(env.pages[0].id, 'meter');
  assert.equal(env.pages[0].title, 'Hermes Timeout Meter');
  assert.equal(env.pages[0].icon, 'watch');

  // Contract §host.5: two toggle commands plus the 15s preview command.
  const palette = areaOf('palette');
  const toggles = palette.filter((r) => /toggle/i.test(r.title || ''));
  assert.equal(toggles.length, 2, 'two palette toggle commands');
  assert.equal(palette.filter((r) => /preview/i.test(r.title || '')).length, 1, 'one palette preview command');
  assert.equal(palette.length, 3, 'palette total = 2 toggles + preview');
  // PaletteContribution is a DATA row: the palette builds the row from
  // `data.label` + `data.run` and drops anything without a label.
  for (const row of palette) {
    assert.equal(typeof row.data?.label, 'string', 'palette row must carry data.label');
    assert.equal(typeof row.data?.run, 'function', 'palette row must carry data.run');
    assert.ok(row.data.label.length > 0, 'palette label must be non-empty');
  }
  // The tracked context seam must be the one used, and it must cover all four
  // control events (request + settled for both clarify and approval).
  assert.deepEqual(
    [...env.ctxEventTypes].sort(),
    ['approval.request', 'approval.settled', 'clarify.request', 'clarify.settled'],
    'ctx.onEvent registered for every control event'
  );

  assert.deepEqual(inst.settings(), {
    enabled: true,
    chatChip: true,
    sendRing: true,
    preset: 'four',
    slots: ['accent', 'green', 'yellow', 'red'],
    sendPreset: 'four',
    sendSlots: ['accent', 'green', 'yellow', 'red'],
    sendWorkingAnim: 'none',
    timeoutSec: 600,
    workingAnim: 'marching-ring',
    workingColor: 'accent',
    idleAnim: 'none',
    idleColor: 'accent',
    waitingAnim: 'fade-ring',
    chipAnimSize: 18,
    chipAnimSide: 'right',
    chipTimerSide: 'right',
    showWaitingTimer: true,
    showWorkingTimer: true,
    showIdleTimer: false,
    showChipDot: true,
    showChipStatus: true,
    showChipDetail: true,
    showChipAnim: true,
    showChipDismiss: true,
  });

  env.dispose();
});

test('clarify.request with timeout_s:600 computes a 600s deadline', async () => {
  const { env, inst, clock } = await startEnv();
  const before = clock.now();
  env.emit('clarify.request', {
    session_id: 'sess-1',
    payload: {
      prompt_id: 'p1',
      kind: 'clarify',
      question: 'Which environment?',
      choices: ['dev', 'prod'],
      timeout_s: 600,
    },
  });

  const wait = inst.__test.wait();
  assert.ok(wait, 'a wait is active');
  assert.equal(wait.kind, 'clarify');
  assert.equal(wait.reason, 'Which environment?');
  assert.equal(wait.startedAt, before);
  assert.equal(wait.endsAt - wait.startedAt, 600000);
  assert.equal(wait.source, 'event');

  const model = inst.__test.model();
  assert.equal(model.fraction, 1, 'ring starts full');
  assert.equal(model.time, '10:00');
  // Contract lists titles in kind order clarify|approval|generic.
  assert.equal(model.title, 'Waiting on you');

  // The 250 ms ticker must recompute from the deadline, not fake a value.
  await clock.advance(300000);
  const half = inst.__test.model();
  assert.ok(Math.abs(half.fraction - 0.5) < 1e-9, 'fraction depletes with the clock');
  assert.equal(half.time, '5:00');
  env.dispose();
});

test('clarify.settled clears the matching prompt', async () => {
  const { env, inst } = await startEnv();
  env.emit('clarify.request', { session_id: 'sess-1', payload: { prompt_id: 'p1', question: 'Q', timeout_s: 60 } });
  assert.ok(inst.__test.wait());

  env.emit('clarify.settled', { session_id: 'sess-1', payload: { prompt_id: 'p1' } });
  assert.equal(inst.__test.wait(), null, 'settled clears the wait');
  assert.equal(inst.__test.model(), null);
  assert.equal(inst.__test.internals().waits, 0);
  env.dispose();
});

test('approval.request without timeout_s is a count-up wait', async () => {
  const { env, inst } = await startEnv();
  env.emit('approval.request', {
    session_id: 'sess-1',
    payload: { prompt_id: 'p2', kind: 'approval', command: 'rm -rf build', description: 'delete build dir' },
  });

  const wait = inst.__test.wait();
  assert.ok(wait);
  assert.equal(wait.kind, 'approval');
  assert.equal(wait.endsAt, null, 'no deadline');
  assert.equal(wait.reason, 'rm -rf build');

  const model = inst.__test.model();
  assert.equal(model.fraction, null, 'indeterminate ring');
  assert.match(model.time, /^waiting /);
  assert.equal(model.title, 'Approval needed');
  env.dispose();
});

test('toggling chatChip off removes the composer.top contribution', async () => {
  const { env, inst } = await startEnv();
  const count = (area) => [...env.registrations.values()].filter((r) => r.area === area).length;
  assert.equal(count('composer.top'), 1);

  inst.setSettings({ chatChip: false });
  assert.equal(count('composer.top'), 0, 'contribution removed when toggled off');
  assert.equal(count('composer.actions'), 1, 'other placement untouched');
  assert.equal(env.storage.get('settings').chatChip, false, 'settings persisted');

  inst.setSettings({ chatChip: true });
  assert.equal(count('composer.top'), 1, 're-registered when toggled back');

  inst.setSettings({ enabled: false });
  assert.equal(count('composer.top'), 0);
  assert.equal(count('composer.actions'), 0);
  env.dispose();
});

test('send ring customization is stored separately from the waiting ring', async () => {
  const { env, inst, clock } = await startEnv();
  inst.setSettings({
    slots: ['green', 'green', 'green', 'green'],
    sendSlots: ['red', 'red', 'red', 'red'],
  });
  let s = inst.settings();
  assert.deepEqual(s.slots, ['green', 'green', 'green', 'green']);
  assert.deepEqual(s.sendSlots, ['red', 'red', 'red', 'red']);

  env.emit('clarify.request', {
    session_id: 'sess-1',
    payload: { prompt_id: 'p-send', question: 'Q', timeout_s: 600 },
  });
  await clock.advance(300000);
  const model = inst.__test.model();
  assert.equal(model.color, 'green', 'waiting/chip ring uses its own slots');
  assert.equal(model.sendColor, 'red', 'send ring uses its own slots');

  inst.setSettings({ sendPreset: 'two' });
  s = inst.settings();
  assert.equal(s.sendPreset, 'two');
  assert.deepEqual(s.sendSlots, ['accent', 'accent', 'accent', 'red']);
  assert.deepEqual(s.slots, ['green', 'green', 'green', 'green'], 'waiting slots untouched');
  assert.equal(s.preset, 'four', 'waiting preset untouched');

  inst.setSettings({ preset: 'solid' });
  s = inst.settings();
  assert.equal(s.preset, 'solid');
  assert.deepEqual(s.slots, ['accent', 'accent', 'accent', 'accent']);
  assert.equal(s.sendPreset, 'two', 'send preset untouched');
  assert.deepEqual(s.sendSlots, ['accent', 'accent', 'accent', 'red'], 'send slots untouched');

  inst.setSettings({ preset: 'custom', sendPreset: 'custom' });
  s = inst.settings();
  assert.equal(s.preset, 'custom', 'custom preset persists');
  assert.equal(s.sendPreset, 'custom', 'custom sendPreset persists');
  env.dispose();
});

test('poll fallback: waiting yields a timed gate that fades over timeoutSec', async () => {
  const { env, inst, clock } = await startEnv();
  env.setSessions([{ id: 'sess-1', status: 'waiting' }]);
  await clock.advance(3000);

  const wait = inst.__test.wait();
  assert.ok(wait, 'poll produced a wait');
  assert.equal(wait.kind, 'gate');
  assert.equal(wait.source, 'poll');
  assert.equal(wait.endsAt - wait.startedAt, 600000, 'fade runs for timeoutSec (600s default)');
  assert.equal(inst.__test.model().fraction, 1, 'ring starts full');

  // Half the configured duration later, half the ring is left: 1% per 1%.
  await clock.advance(300000);
  const half = inst.__test.model().fraction;
  assert.ok(Math.abs(half - 0.5) < 0.02, 'fraction tracks elapsed / duration, got ' + half);

  env.setSessions([{ id: 'sess-1', status: 'idle' }]);
  await clock.advance(3000);
  assert.equal(inst.__test.wait(), null, 'gate wait drops when the session stops waiting');
  env.dispose();
});

test('poll fallback: working yields a spinning busy wait, then clears', async () => {
  const { env, inst, clock } = await startEnv();
  // An approval never leaves `working`, which is why this state exists at all.
  env.setSessions([{ id: 'sess-1', status: 'working' }]);
  await clock.advance(3000);

  const wait = inst.__test.wait();
  assert.ok(wait, 'busy turn draws something');
  assert.equal(wait.kind, 'busy');
  assert.equal(wait.endsAt, null, 'no deadline: the ring spins');
  assert.equal(inst.__test.model().fraction, null, 'indeterminate ring');
  assert.equal(inst.__test.model().title, 'Working');

  env.setSessions([{ id: 'sess-1', status: 'idle' }]);
  await clock.advance(3000);
  assert.equal(inst.__test.wait(), null, 'busy wait clears when the turn ends');
  env.dispose();
});

test('working/idle animation settings persist and idle animation activates when idle', async () => {
  const { env, inst, clock } = await startEnv();
  inst.setSettings({
    workingAnim: 'dots-bands',
    workingColor: '#3388ff',
    idleAnim: 'orb-halo',
    idleColor: '#aa66ff',
    waitingAnim: 'orbit-track',
  });
  const s = inst.settings();
  assert.equal(s.workingAnim, 'dots-bands');
  assert.equal(s.workingColor, '#3388ff');
  assert.equal(s.idleAnim, 'orb-halo');
  assert.equal(s.idleColor, '#aa66ff');
  assert.equal(s.waitingAnim, 'orbit-track');

  // With idleAnim enabled, idle state produces an idle model (no timer by default).
  let model = inst.__test.model();
  assert.ok(model, 'idle model active when idleAnim != none');
  assert.equal(model.kind, 'idle');
  assert.equal(model.title, 'Idle');
  assert.equal(model.time, '');
  assert.equal(model.idleAnim, 'orb-halo');
  assert.equal(model.color, '#aa66ff');
  assert.equal(model.sendColor, '#aa66ff');

  // Enabling showIdleTimer + left layout + custom size populates elapsed idle time and layout flags.
  inst.setSettings({ showIdleTimer: true, chipAnimSide: 'left', chipTimerSide: 'left', chipAnimSize: 30 });
  await clock.advance(5040);
  model = inst.__test.model();
  assert.equal(model.time, '0:05');
  assert.equal(model.showIdleTimer, true);
  assert.equal(model.chipAnimSide, 'left');
  assert.equal(model.chipTimerSide, 'left');
  assert.equal(model.chipAnimSize, 30);

  inst.setSettings({ chipAnimSide: 'center', showChipDot: false, showChipDismiss: false });
  assert.equal(inst.__test.model().chipAnimSide, 'center');
  assert.equal(inst.__test.model().showChipDot, false);
  assert.equal(inst.__test.model().showChipDismiss, false);

  // Busy turn takes priority and uses workingAnim + workingColor.
  env.setSessions([{ id: 'sess-1', status: 'working' }]);
  await clock.advance(3000);
  model = inst.__test.model();
  assert.equal(model.kind, 'busy');
  assert.equal(model.workingAnim, 'dots-bands');
  assert.equal(model.color, '#3388ff');
  assert.equal(model.sendColor, '#3388ff');

  // Returning to idle restores the idle animation.
  env.setSessions([{ id: 'sess-1', status: 'idle' }]);
  await clock.advance(3000);
  model = inst.__test.model();
  assert.equal(model.kind, 'idle');
  assert.equal(model.idleAnim, 'orb-halo');

  // Verify composer placements: idle renders in the chip only (never the send ring);
  // working renders in the send ring only when sendWorkingAnim is enabled.
  const regs = [...env.registrations.values()];
  const chipReg = regs.find((r) => r.area === 'composer.top');
  const ringReg = regs.find((r) => r.area === 'composer.actions');
  const view = (reg) => reg.render().type();
  assert.ok(view(chipReg), 'idle chip renders when idleAnim is active');
  assert.equal(view(ringReg), null, 'send ring stays hidden while idle');

  env.setSessions([{ id: 'sess-1', status: 'working' }]);
  await clock.advance(3000);
  assert.ok(view(chipReg), 'working chip renders');
  assert.equal(view(ringReg), null, 'send ring stays hidden while working when sendWorkingAnim is none');

  // Non-ring values are rejected for sendWorkingAnim; hollow ring animations are accepted.
  inst.setSettings({ sendWorkingAnim: 'orb-halo' });
  assert.equal(inst.settings().sendWorkingAnim, 'none', 'non-ring sendWorkingAnim rejected');
  assert.equal(view(ringReg), null);

  inst.setSettings({ sendWorkingAnim: 'spinner' });
  assert.equal(inst.settings().sendWorkingAnim, 'spinner');
  const busyRingEl = view(ringReg);
  assert.ok(busyRingEl && busyRingEl.props.model.sendWorkingAnim === 'spinner', 'send ring renders working ring when opted in');

  // Returning to idle still keeps the send ring hidden even when sendWorkingAnim is set.
  env.setSessions([{ id: 'sess-1', status: 'idle' }]);
  await clock.advance(3000);
  assert.equal(view(ringReg), null, 'send ring stays hidden on idle even when sendWorkingAnim is enabled');

  // Dismissing idle hides it until next turn or setting change.
  inst.__test.dismiss();
  assert.equal(inst.__test.model(), null);

  // Switching idleAnim back to 'none' disables idle display.
  inst.setSettings({ idleAnim: 'none' });
  assert.equal(inst.__test.model(), null);
  env.dispose();
});

test('poll is skipped when a deadline wait is known or no session is focused', async () => {
  const { env, inst, clock } = await startEnv();
  env.emit('clarify.request', { session_id: 'sess-1', payload: { prompt_id: 'p1', timeout_s: 600 } });
  const before = env.requests.filter((r) => r.method === 'session.active_list').length;
  await clock.advance(3000);
  // Only the poll counts here: the start-up clarify-timeout config read is a
  // separate one-shot RPC and must not be mistaken for polling.
  assert.equal(
    env.requests.filter((r) => r.method === 'session.active_list').length,
    before,
    'no active_list request while a deadline is known'
  );

  const second = await startEnv();
  second.env.setFocused(null);
  await second.clock.advance(3000);
  assert.equal(second.env.requests.filter((r) => r.method === 'session.active_list').length, 0, 'no polling without focus');

  env.dispose();
  second.env.dispose();
});

test('preview command installs a 15s wait and expiry clears it', async () => {
  const { env, inst, clock } = await startEnv();
  const preview = [...env.registrations.values()].find((r) => /preview/i.test(r.title || ''));
  assert.ok(preview && typeof preview.data?.run === 'function');
  preview.data.run();

  const wait = inst.__test.wait();
  assert.ok(wait);
  assert.equal(wait.endsAt - wait.startedAt, 15000);

  await clock.advance(15000);
  assert.equal(inst.__test.wait(), null, 'preview expires on its own');

  // previewWorking installs a 15s indeterminate busy preview that expires cleanly.
  inst.setSettings({ workingAnim: 'dots-bands', workingColor: '#00f1f1' });
  inst.previewWorking(15);
  const wWait = inst.__test.wait();
  assert.ok(wWait);
  assert.equal(wWait.kind, 'busy');
  assert.equal(wWait.endsAt, null, 'working preview is indeterminate');
  assert.equal(wWait.expiresAt - wWait.startedAt, 15000);
  const wModel = inst.__test.model();
  assert.equal(wModel.fraction, null);
  assert.equal(wModel.title, 'Working');
  assert.equal(wModel.workingAnim, 'dots-bands');
  assert.equal(wModel.color, '#00f1f1');
  await clock.advance(15000);
  assert.equal(inst.__test.wait(), null, 'working preview expires on its own after 15s');
  env.dispose();
});

test('registered render functions produce component elements', async () => {
  const { env, inst } = await startEnv();
  const regs = [...env.registrations.values()];
  const chip = regs.find((r) => r.area === 'composer.top');
  const ring = regs.find((r) => r.area === 'composer.actions');

  // render() mounts a component that subscribes to the store, so the tick is
  // visible. Calling the wrapper's function (as React would) yields the view.
  const view = (reg) => {
    const el = reg.render();
    assert.ok(el && typeof el.type === 'function', 'render returns a subscribing component');
    return el.type();
  };

  assert.equal(view(chip), null, 'nothing to render before a wait exists');
  assert.equal(view(ring), null);

  env.emit('clarify.request', { session_id: 'sess-1', payload: { prompt_id: 'p9', question: 'Q', timeout_s: 30 } });
  const chipEl = view(chip);
  const ringEl = view(ring);
  assert.ok(chipEl && chipEl.props && chipEl.props.model, 'chip renders the UI component with a model');
  assert.ok(ringEl && ringEl.props && ringEl.props.model, 'ring renders the UI component with a model');
  assert.equal(chipEl.props.model.kind, 'clarify');

  const pageEl = view(env.pages[0]);
  assert.ok(pageEl && pageEl.props && pageEl.props.settings, 'settings page renders with settings');
  assert.equal(pageEl.props.settings.chatChip, true);
  assert.ok(pageEl.props.previewModel, 'settings page receives the live wait model so a preview shows there');
  assert.equal(pageEl.props.previewModel.kind, 'clarify');

  env.emit('clarify.settled', { payload: { prompt_id: 'p9' } });
  assert.equal(view(chip), null, 'chip goes away with the wait');
  env.dispose();
});

test('a replayed clarify.request does not restart the countdown', async () => {
  const { env, inst, clock } = await startEnv();
  env.emit('clarify.request', { session_id: 'sess-1', payload: { prompt_id: 'p-replay', question: 'Q', timeout_s: 600 } });
  const first = inst.__test.wait();
  assert.equal(first.endsAt - first.startedAt, 600000);

  await clock.advance(120000);
  // A reconnect replays the same control event.
  env.emit('clarify.request', { session_id: 'sess-1', payload: { prompt_id: 'p-replay', question: 'Q', timeout_s: 600 } });
  const again = inst.__test.wait();

  assert.equal(again.startedAt, first.startedAt, 'origin survives the replay');
  assert.equal(again.endsAt, first.endsAt, 'deadline survives the replay');
  assert.ok(inst.__test.model().fraction < 0.85, 'fraction reflects elapsed time, not a reset');
  env.dispose();
});

test('settled for an unknown prompt_id leaves another open prompt running', async () => {
  const { env, inst } = await startEnv();
  env.emit('clarify.request', { session_id: 'sess-1', payload: { prompt_id: 'p-live', question: 'Q', timeout_s: 60 } });
  assert.ok(inst.__test.wait(), 'the prompt is tracked');

  env.emit('clarify.settled', { session_id: 'sess-1', payload: { prompt_id: 'p-other' } });
  const still = inst.__test.wait();
  assert.ok(still, 'an unrelated settle must not cancel this prompt');
  assert.equal(still.promptId, 'p-live');
  env.dispose();
});

test('clarify timeout syncs from config.get on start', async () => {
  const { env, inst } = await startEnv({
    configGet: (params) => Promise.resolve(params.key === 'clarify_timeout' ? { value: '900' } : {}),
  });
  await inst.__test.refreshClarifyTimeout();
  assert.equal(inst.__test.clarifyTimeout(), 900);
  assert.equal(inst.settings().timeoutSec, 900, 'the ring fade follows the real deadline');
  assert.equal(env.storage.get('settings').timeoutSec, 900, 'the synced value persists');
  env.dispose();
});

test('clarify timeout falls back to the full config on a core without the dedicated getter', async () => {
  const { env, inst } = await startEnv({
    configGet: (params) => {
      if (params.key === 'clarify_timeout') return Promise.reject(new Error('unknown config key: clarify_timeout'));
      if (params.key === 'full') return Promise.resolve({ config: { agent: { clarify_timeout: 900 } } });
      return Promise.resolve({});
    },
  });
  await inst.__test.refreshClarifyTimeout();
  assert.equal(inst.__test.clarifyTimeout(), 900);
  assert.equal(inst.settings().timeoutSec, 900);
  env.dispose();
});

test('clarify timeout prefers the plugin backend route over config.get', async () => {
  const restCalls = [];
  const { env, inst } = await startEnv({
    rest: (path, dict) => {
      restCalls.push({ path, dict });
      return Promise.resolve({ value: 1200 });
    },
    configGet: () => Promise.resolve({ value: '900' }),
  });
  await inst.__test.refreshClarifyTimeout();
  assert.equal(inst.__test.clarifyTimeout(), 1200, 'backend value wins');
  assert.ok(restCalls.length >= 1, 'backend route was consulted (start + explicit refresh)');
  assert.ok(restCalls.every((c) => c.path === '/clarify-timeout'));
  assert.equal(
    env.requests.filter((r) => r.method === 'config.get').length,
    0,
    'config RPC is not consulted once the backend answers'
  );
  env.dispose();
});

test('clarify timeout falls back to config.get when the backend is absent', async () => {
  const { env, inst } = await startEnv({
    rest: () => Promise.reject(new Error('backend not mounted')),
    configGet: (params) => Promise.resolve(
      params.key === 'clarify_timeout' ? { value: '900' } : {}
    ),
  });
  await inst.__test.refreshClarifyTimeout();
  assert.equal(inst.__test.clarifyTimeout(), 900, 'standalone installs still sync via config.get');
  env.dispose();
});

test('a projected full config (no agent section) reads as not-read, never a fabricated 90', async () => {
  // The Desktop canonical owner answers key=full with a presentation
  // projection that strips `agent`, and refuses unknown keys: on stock
  // Desktop the dedicated getter and the full read both miss. The plugin
  // must keep its local fallback and say so, not display the 90s default.
  const { env, inst } = await startEnv({
    configGet: (params) => {
      if (params.key === 'clarify_timeout') return Promise.reject(new Error('invalid_params'));
      if (params.key === 'full') {
        return Promise.resolve({
          config: { display: { skin: 'morrow' }, approvals: { mode: 'off' } },
        });
      }
      return Promise.resolve({});
    },
  });
  const n = await inst.__test.refreshClarifyTimeout();
  assert.equal(n, null);
  assert.equal(inst.__test.clarifyTimeout(), null);
  assert.equal(inst.settings().timeoutSec, 600, 'local fallback stands; no invented 90');
  env.dispose();
});

test('refresh re-reads the clarify timeout after the user changes it themselves', async () => {
  let current = 900;
  const { env, inst } = await startEnv({
    configGet: (params) => Promise.resolve(params.key === 'clarify_timeout' ? { value: String(current) } : {}),
  });
  await inst.__test.refreshClarifyTimeout();
  assert.equal(inst.__test.clarifyTimeout(), 900);

  current = 1200; // the user ran `hermes config set agent.clarify_timeout 1200` themselves
  await inst.__test.refreshClarifyTimeoutFromPage();
  assert.equal(inst.__test.clarifyTimeout(), 1200);
  assert.equal(inst.settings().timeoutSec, 1200, 'the fade follows the externally changed value');
  assert.match(inst.__test.clarifyStatus().message, /agent\.clarify_timeout = 1200s/);
  env.dispose();
});

test('copyClarifyCommand copies the set command and never writes Hermes config', async () => {
  const { env, inst } = await startEnv({
    configGet: (params) => Promise.resolve(params.key === 'clarify_timeout' ? { value: '900' } : {}),
  });
  await inst.__test.refreshClarifyTimeout();
  const copied = [];
  env.ctx.os = { writeClipboard: (text) => { copied.push(text); return Promise.resolve(true); } };

  const ok = await inst.copyClarifyCommand();
  assert.equal(ok, true);
  assert.deepEqual(copied, ['hermes config set agent.clarify_timeout 900']);
  assert.equal(inst.__test.clarifyStatus().state, 'copied');
  assert.equal(
    env.requests.filter((r) => r.method === 'config.set').length,
    0,
    'no config.set write is ever issued'
  );
  env.dispose();
});

test('dismissing a poll-derived wait keeps it dismissed until status changes', async () => {
  const { env, inst, clock } = await startEnv();
  env.setSessions([{ id: 'sess-1', status: 'working' }]);
  await clock.advance(3000);
  assert.equal(inst.__test.wait()?.kind, 'busy');

  inst.__test.dismiss();
  assert.equal(inst.__test.wait(), null, 'busy chip dismissed');

  // Next poll still sees working — must stay dismissed instead of popping back up.
  await clock.advance(3000);
  assert.equal(inst.__test.wait(), null, 'remains dismissed while same status persists');

  // Leaving working and entering waiting clears the dismissal.
  env.setSessions([{ id: 'sess-1', status: 'waiting' }]);
  await clock.advance(3000);
  assert.equal(inst.__test.wait()?.kind, 'gate', 'new wait state displays again');
  env.dispose();
});

test('settings sanitization guards null/empty numeric values and hostile slots', async () => {
  const { env, inst } = await startEnv();
  inst.setSettings({
    timeoutSec: null,
    chipAnimSize: '',
    slots: ['<script>alert(1)</script>', 'green', '#ABCDEF', 'bogus'],
    sendSlots: ['not-a-color', 'yellow', '#112233', 'red'],
  });
  const s = inst.settings();
  assert.equal(s.timeoutSec, 600, 'null timeoutSec falls back to default 600, not 0');
  assert.equal(s.chipAnimSize, 18, 'empty chipAnimSize falls back to default 18, not 12');
  assert.deepEqual(s.slots, ['accent', 'green', '#abcdef', 'red']);
  assert.deepEqual(s.sendSlots, ['accent', 'yellow', '#112233', 'red']);
  env.dispose();
});

test('STYLE mounts in document.head on start and removes on stop', async () => {
  const appended = [];
  let removed = 0;
  const prevDoc = globalThis.document;
  globalThis.document = {
    head: {
      append(el) { appended.push(el); },
    },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        attrs: {},
        textContent: '',
        setAttribute(k, v) { this.attrs[k] = v; },
        remove() { removed += 1; },
      };
    },
  };
  try {
    const { env } = await startEnv();
    assert.equal(appended.length, 1, 'style tag mounted on start');
    assert.equal(appended[0].tagName, 'STYLE');
    assert.equal(appended[0].attrs['data-wt-style'], 'hermes-timeout-meter');
    assert.ok(appended[0].textContent.includes('transition: stroke 600ms ease'));
    assert.equal(appended[0].textContent.includes('data-slot'), false);
    env.dispose();
    assert.equal(removed, 1, 'style tag removed on stop');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('polling skips when disabled or both placements are off', async () => {
  const { env, inst, clock } = await startEnv();
  inst.setSettings({ chatChip: false, sendRing: false });
  const before = env.requests.filter((r) => r.method === 'session.active_list').length;
  await clock.advance(6000);
  assert.equal(
    env.requests.filter((r) => r.method === 'session.active_list').length,
    before,
    'no active_list polling when both placements are off'
  );
  env.dispose();
});

test('event-derived wait reappears immediately when switching back to its chat', async () => {
  const { env, inst, clock } = await startEnv();
  env.emit('clarify.request', {
    session_id: 'sess-1',
    payload: { prompt_id: 'p-switch', question: 'Deploy?', timeout_s: 600 },
  });
  assert.equal(inst.__test.wait()?.promptId, 'p-switch');

  // Switching to an idle chat hides the wait and stops the 120ms ticker.
  env.setFocused('sess-2');
  assert.equal(inst.__test.wait(), null, 'wait hidden on unfocused chat');
  assert.equal(inst.__test.pendingTimers().ticker, false, 'ticker stopped while unfocused chat is idle');

  // Switching back restores the wait immediately via focusedSessionId subscription.
  env.setFocused('sess-1');
  assert.equal(inst.__test.wait()?.promptId, 'p-switch', 'wait restored on refocus');
  assert.equal(inst.__test.pendingTimers().ticker, true, 'ticker resumed');

  // Even without subscription notification (silent focus change), pollOnce recovers the wait.
  env.setFocusedSilent('sess-2');
  await clock.advance(120);
  assert.equal(inst.__test.wait(), null);
  assert.equal(inst.__test.pendingTimers().ticker, false);

  env.setFocusedSilent('sess-1');
  await clock.advance(3000);
  assert.equal(inst.__test.wait()?.promptId, 'p-switch', 'pollOnce recovers event wait when focus changed silently');
  env.dispose();
});

test('unlimited waits use waiting band 0 colours instead of workingColor', async () => {
  const { env, inst } = await startEnv();
  inst.setSettings({
    slots: ['green', 'yellow', 'yellow', 'red'],
    sendSlots: ['#112233', 'yellow', 'yellow', 'red'],
    workingColor: '#ff00ff',
  });
  env.emit('approval.request', {
    session_id: 'sess-1',
    payload: { prompt_id: 'p-unlim', kind: 'approval', command: 'ls', timeout_s: 0 },
  });
  const model = inst.__test.model();
  assert.equal(model.fraction, null);
  assert.equal(model.color, 'green', 'unlimited approval uses waiting slot 0, not workingColor');
  assert.equal(model.sendColor, '#112233', 'unlimited approval uses sendSlots[0], not workingColor');
  env.dispose();
});

test('idle animation does not tick when chatChip is disabled', async () => {
  const { env, inst } = await startEnv();
  inst.setSettings({ idleAnim: 'spinner', chatChip: false, sendRing: true });
  assert.equal(inst.__test.wait(), null, 'no idle wait generated when chatChip is off');
  assert.equal(inst.__test.pendingTimers().ticker, false, 'no idle ticker when chatChip is off');
  env.dispose();
});

test('overlapping refreshClarifyTimeout ignores stale out-of-order response', async () => {
  const resolvers = [];
  const { env, inst } = await startEnv({
    rest: () => new Promise((resolve) => { resolvers.push(resolve); }),
  });
  // start() kicked off request #1; trigger manual refresh #2 before #1 finishes.
  const p2 = inst.__test.refreshClarifyTimeout();
  assert.ok(resolvers.length >= 2);
  // Newer request resolves first with 1200.
  resolvers[resolvers.length - 1]({ value: 1200 });
  await p2;
  assert.equal(inst.__test.clarifyTimeout(), 1200);
  // Older request resolves later with 300 — must NOT overwrite 1200.
  resolvers[0]({ value: 300 });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(inst.__test.clarifyTimeout(), 1200, 'stale response ignored');
  env.dispose();
});

// ---- harness plumbing -------------------------------------------------------

// The plugin reads Date.now() and setInterval() by design; point both at the
// active fake clock for the duration of the test file so intervals and
// timestamps share one timeline (and no real timers keep the process alive).
const realDateNow = Date.now;
let activeClock = null;
Date.now = () => (activeClock ? activeClock.now() : realDateNow());

function makeClock(start = 1700000000000) {
  let now = start;
  let seq = 0;
  const jobs = new Map();
  return {
    now: () => now,
    setInterval(fn, ms) {
      const id = ++seq;
      const span = Math.max(1, Math.floor(Number(ms) || 1));
      jobs.set(id, { fn, ms: span, next: now + span, repeat: true });
      return id;
    },
    setTimeout(fn, ms) {
      const id = ++seq;
      const span = Math.max(0, Math.floor(Number(ms) || 0));
      jobs.set(id, { fn, ms: span, next: now + span, repeat: false });
      return id;
    },
    clearInterval(id) {
      jobs.delete(id);
    },
    clearTimeout(id) {
      jobs.delete(id);
    },
    size() {
      return jobs.size;
    },
    install() {
      globalThis.setInterval = (fn, ms) => this.setInterval(fn, ms);
      globalThis.clearInterval = (id) => this.clearInterval(id);
    },
    async advance(ms) {
      const target = now + Math.max(0, Math.floor(Number(ms) || 0));
      for (;;) {
        let pick = null;
        for (const [id, job] of jobs) {
          if (job.next <= target && (!pick || job.next < pick.job.next)) pick = { id, job };
        }
        if (!pick) break;
        now = pick.job.next;
        if (pick.job.repeat) pick.job.next = now + pick.job.ms;
        else jobs.delete(pick.id);
        pick.job.fn();
        await Promise.resolve();
        await new Promise((r) => setImmediate(r));
      }
      now = target;
      await Promise.resolve();
      await new Promise((r) => setImmediate(r));
    },
  };
}

function makeEnv(clock, opts = {}) {
  let focused = 'sess-1';
  let sessions = [{ id: 'sess-1', status: 'idle' }];
  const registrations = new Map();
  const pages = [];
  const disposers = [];
  const storage = new Map();
  const listeners = new Map();
  const ctxEventTypes = new Set();
  const requests = [];
  let seq = 0;

  const ctx = {
    storage: {
      get: (key, fallback) => (storage.has(key) ? storage.get(key) : fallback),
      set: (key, value) => {
        storage.set(key, value);
      },
    },
    register(cfg) {
      const id = cfg.id || 'anon-' + ++seq;
      registrations.set(id, cfg);
      return () => {
        registrations.delete(id);
      };
    },
    registerSettingsPage(cfg) {
      pages.push(cfg);
      return () => {
        const i = pages.indexOf(cfg);
        if (i >= 0) pages.splice(i, 1);
      };
    },
    unregister(id) {
      registrations.delete(id);
    },
    onDispose(fn) {
      disposers.push(fn);
    },
    // The plugin's own backend door (dashboard/plugin_api.py). Absent unless a
    // test opts in, mirroring a standalone install with no backend half.
    ...(typeof opts.rest === 'function' ? { rest: (path, dict) => opts.rest(path, dict) } : {}),
    // The real PluginContext seam. Share `listeners` with the host stub so
    // emit() reaches whichever door the plugin picked, and record that the
    // tracked door was the one used.
    onEvent(type, fn) {
      ctxEventTypes.add(type);
      const arr = listeners.get(type) || [];
      arr.push(fn);
      listeners.set(type, arr);
      return () => {
        const list = listeners.get(type) || [];
        const i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
      };
    },
    // Scoped timers return a disposer, not an id.
    setInterval(fn, ms) {
      const handle = globalThis.setInterval(fn, ms);
      return () => globalThis.clearInterval(handle);
    },
  };

  const host = {
    state: { focusedSessionId: { get: () => focused } },
    onEvent(type, fn) {
      const arr = listeners.get(type) || [];
      arr.push(fn);
      listeners.set(type, arr);
      return () => {
        const list = listeners.get(type) || [];
        const i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
      };
    },
    request(method, params) {
      requests.push({ method, params });
      if (method === 'session.active_list') return Promise.resolve({ sessions: sessions.map((s) => ({ ...s })) });
      if (method === 'config.get' && typeof opts.configGet === 'function') return opts.configGet(params);
      return Promise.resolve({});
    },
  };

  // The bundle imports the SDK `host`, not ctx.host. Point that door at this
  // mock so the plugin's RPC and focused-session reads hit the test's data.
  Object.defineProperty(globalThis, '__wtFocused', {
    configurable: true,
    get: () => focused,
  });
  globalThis.__wtRequest = (method, params) => host.request(method, params);

  const env = {
    ctx,
    host,
    clock,
    registrations,
    pages,
    storage,
    requests,
    emit(type, event) {
      for (const fn of (listeners.get(type) || []).slice()) fn(event);
    },
    ctxEventTypes,
    listenerCount(type) {
      return (listeners.get(type) || []).length;
    },
    setSessions(next) {
      sessions = next;
    },
    setFocused(id) {
      focused = id;
      if (globalThis.__wtFocusSubs) {
        for (const fn of Array.from(globalThis.__wtFocusSubs)) fn(focused);
      }
    },
    setFocusedSilent(id) {
      focused = id;
    },
    dispose() {
      while (disposers.length) {
        try {
          disposers.pop()();
        } catch (err) {
          /* ignore */
        }
      }
      for (const key of Array.from(listeners.keys())) listeners.set(key, []);
    },
  };

  return env;
}

async function startEnv(opts = {}) {
  const clock = makeClock();
  activeClock = clock;
  clock.install();
  const env = makeEnv(clock, opts);
  // No ctx.host: the real PluginContext has no such field, and the bundle reads the
  // SDK host through the stub module instead.
  const inst = plugin.register(env.ctx);
  return { env, inst, clock };
}
