// WT_HOST — ctx wiring for the Hermes Timeout Meter desktop plugin.
// Event/poll state machine, contributions, settings page, palette commands.
// Pure of imports: every dependency arrives through deps so the same file can
// run under the test harness and inside the concatenated bundle.

const WT_HOST = (() => {
  const DEFAULT_SETTINGS = {
    enabled: true,
    chatChip: true,
    sendRing: true,
    preset: 'four',
    slots: ['accent', 'green', 'yellow', 'red'],
    // The ring drawn around the send button keeps its own preset, band colours,
    // and optional working ring animation ('none' hides it while working; idle
    // never draws over the send button).
    sendPreset: 'four',
    sendSlots: ['accent', 'green', 'yellow', 'red'],
    sendWorkingAnim: 'none',
    // Fade duration for a wait that reports `waiting`. It mirrors the real
    // deadline, `agent.clarify_timeout`: on start (and on Refresh in the
    // settings page) the host reads that value back with config.get and
    // syncs this to it. The plugin never writes Hermes config itself — the
    // settings page shows the value and the command that changes it. This
    // constant is only the fallback for when no config read answers.
    timeoutSec: 600,
    // Animation preset + overlay colour for the working (busy/thinking) state.
    workingAnim: 'marching-ring',
    workingColor: 'accent',
    // Animation preset + overlay colour when idle ('none' disables idle display).
    idleAnim: 'none',
    idleColor: 'accent',
    // Animation preset for the waiting (countdown) state.
    waitingAnim: 'fade-ring',
    // Chip layout: animation size (px), animation placement ('left' | 'center' | 'right'),
    // and timer placement ('left' | 'right').
    chipAnimSize: 18,
    chipAnimSide: 'right',
    chipTimerSide: 'right',
    // Per-state timer visibility in the chat chip.
    showWaitingTimer: true,
    showWorkingTimer: true,
    showIdleTimer: false,
    // Per-element visibility in the chat chip.
    showChipDot: true,
    showChipStatus: true,
    showChipDetail: true,
    showChipAnim: true,
    showChipDismiss: true,
  };

  const SETTLE_TYPES = { 'clarify.request': 'clarify', 'approval.request': 'approval' };
  const EVENT_TYPES = ['clarify.request', 'approval.request', 'clarify.settled', 'approval.settled'];
  const POLL_MS = 3000;
  const TICK_MS = 120;
  const PREVIEW_MS = 15000;

  function isFn(v) {
    return typeof v === 'function';
  }

  function nowDefault() {
    return Date.now();
  }

  function makeFallbackAtom(initial) {
    let value = initial;
    const subs = new Set();
    return {
      get: () => value,
      set: (next) => {
        value = next;
        subs.forEach((fn) => {
          try {
            fn(value);
          } catch (err) {
            /* subscriber errors must not break the timer */
          }
        });
      },
      subscribe: (fn) => {
        subs.add(fn);
        return () => subs.delete(fn);
      },
    };
  }

  const HEX_RE = /^#[0-9a-f]{6}$/i;
  const TOKEN_SET = { accent: true, green: true, yellow: true, red: true };

  function cleanColor(value, fallback) {
    if (typeof value === 'string') {
      const v = value.trim().toLowerCase();
      if (TOKEN_SET[v]) return v;
      if (HEX_RE.test(v)) return v;
    }
    return fallback || 'accent';
  }

  function isNumericSetting(value) {
    return value !== null && value !== undefined && value !== '' && typeof value !== 'boolean' && Number.isFinite(Number(value));
  }

  function cleanSlots(list, fallback) {
    const fb = Array.isArray(fallback) && fallback.length === 4 ? fallback : DEFAULT_SETTINGS.slots;
    if (!Array.isArray(list) || list.length !== 4) return fb.slice();
    return [0, 1, 2, 3].map((i) => cleanColor(list[i], fb[i]));
  }

  function cloneSettings(input, core) {
    const base = input && typeof input === 'object' ? input : {};
    const workingTable = core && core.WORKING_ANIMS ? core.WORKING_ANIMS : null;
    const sendWorkingTable = core && core.SEND_WORKING_ANIMS ? core.SEND_WORKING_ANIMS : null;
    const idleTable = core && core.IDLE_ANIMS ? core.IDLE_ANIMS : null;
    const waitingTable = core && core.WAITING_ANIMS ? core.WAITING_ANIMS : null;
    const validWorking = typeof base.workingAnim === 'string' && base.workingAnim &&
      (!workingTable || Object.prototype.hasOwnProperty.call(workingTable, base.workingAnim));
    const validSendWorking = typeof base.sendWorkingAnim === 'string' && base.sendWorkingAnim &&
      (sendWorkingTable
        ? Object.prototype.hasOwnProperty.call(sendWorkingTable, base.sendWorkingAnim)
        : (base.sendWorkingAnim === 'none' || base.sendWorkingAnim === 'marching-ring' ||
            base.sendWorkingAnim === 'spinner' || base.sendWorkingAnim === 'orbit' ||
            base.sendWorkingAnim === 'pulse-ring'));
    const validIdle = typeof base.idleAnim === 'string' && base.idleAnim &&
      (base.idleAnim === 'none' ||
        (idleTable ? Object.prototype.hasOwnProperty.call(idleTable, base.idleAnim)
          : !workingTable || Object.prototype.hasOwnProperty.call(workingTable, base.idleAnim)));
    const validWaiting = typeof base.waitingAnim === 'string' && base.waitingAnim &&
      (!waitingTable || Object.prototype.hasOwnProperty.call(waitingTable, base.waitingAnim));
    const slots = cleanSlots(base.slots, DEFAULT_SETTINGS.slots);
    const sendSlots = Array.isArray(base.sendSlots) && base.sendSlots.length === 4
      ? cleanSlots(base.sendSlots, DEFAULT_SETTINGS.sendSlots)
      : slots.slice();
    return {
      enabled: base.enabled !== false,
      chatChip: base.chatChip !== false,
      sendRing: base.sendRing !== false,
      preset: typeof base.preset === 'string' ? base.preset : DEFAULT_SETTINGS.preset,
      slots: slots,
      // Older stored settings have no send-ring keys: start the send ring from
      // the waiting ring's current preset/slots so its look does not jump.
      sendPreset: typeof base.sendPreset === 'string'
        ? base.sendPreset
        : (typeof base.preset === 'string' ? base.preset : DEFAULT_SETTINGS.sendPreset),
      sendSlots: sendSlots,
      sendWorkingAnim: validSendWorking ? base.sendWorkingAnim : DEFAULT_SETTINGS.sendWorkingAnim,
      timeoutSec: isNumericSetting(base.timeoutSec)
        ? Math.min(Math.max(Number(base.timeoutSec), 0), 86400)
        : DEFAULT_SETTINGS.timeoutSec,
      workingAnim: validWorking ? base.workingAnim : DEFAULT_SETTINGS.workingAnim,
      workingColor: cleanColor(base.workingColor, DEFAULT_SETTINGS.workingColor),
      idleAnim: validIdle ? base.idleAnim : DEFAULT_SETTINGS.idleAnim,
      idleColor: cleanColor(base.idleColor, DEFAULT_SETTINGS.idleColor),
      waitingAnim: validWaiting ? base.waitingAnim : DEFAULT_SETTINGS.waitingAnim,
      chipAnimSize: isNumericSetting(base.chipAnimSize)
        ? Math.min(Math.max(Math.round(Number(base.chipAnimSize)), 12), 48)
        : DEFAULT_SETTINGS.chipAnimSize,
      chipAnimSide: base.chipAnimSide === 'left' || base.chipAnimSide === 'center' ? base.chipAnimSide : 'right',
      chipTimerSide: base.chipTimerSide === 'left' ? 'left' : 'right',
      showWaitingTimer: base.showWaitingTimer !== false,
      showWorkingTimer: base.showWorkingTimer !== false,
      showIdleTimer: base.showIdleTimer === true,
      showChipDot: base.showChipDot !== false,
      showChipStatus: base.showChipStatus !== false,
      showChipDetail: base.showChipDetail !== false,
      showChipAnim: base.showChipAnim !== false,
      showChipDismiss: base.showChipDismiss !== false,
    };
  }

  function create(ctx, deps) {
    const d = deps || {};
    const core = d.CORE || {};
    const ui = d.UI || {};
    const host = d.host || {};
    const areaNames = d.areas || {};
    const AREA_TOP = areaNames.composerTop || 'composer.top';
    const AREA_ACTIONS = areaNames.composerActions || 'composer.actions';
    const AREA_PALETTE = areaNames.palette || 'palette';

    const jsx = isFn(d.jsx) ? d.jsx : (type, props) => ({ type, props: props || {} });
    const atom = isFn(d.atom) ? d.atom : makeFallbackAtom;
    const useValue = isFn(d.useValue) ? d.useValue : (a) => (a && isFn(a.get) ? a.get() : undefined);
    const now = isFn(d.now) ? d.now : nowDefault;
    const timers = d.timers || {};
    // Prefer the context's scoped timers: they are cleared on unload/reload, so a
    // poller can never outlive the plugin. Each returns a disposer, not an id.
    const ctxInterval = isFn(ctx && ctx.setInterval) ? ctx.setInterval : null;
    const every = isFn(timers.setInterval)
      ? timers.setInterval
      : ctxInterval
        ? (fn, ms) => ctxInterval(fn, ms)
        : (fn, ms) => setInterval(fn, ms);
    const clearEvery = isFn(timers.clearInterval)
      ? timers.clearInterval
      : ctxInterval
        ? (handle) => { if (isFn(handle)) handle(); }
        : (id) => clearInterval(id);

    let started = false;
    let disposed = false;
    let seq = 0;
    let lastFocused = null;
    let ticker = null;
    let poller = null;
    let generic = null;
    let pollDismissed = null;
    let preview = null;
    let idleDismissed = false;
    let idleStartedAt = null;
    let styleEl = null;
    let focusOff = null;
    let clarifyReqSeq = 0;
    const waits = new Map();
    const eventOffs = [];
    const mounts = new Map();
    let settingsPageDisposer = null;

    function storedSettings() {
      try {
        if (ctx && ctx.storage && isFn(ctx.storage.get)) {
          const raw = ctx.storage.get('settings', DEFAULT_SETTINGS);
          if (raw && typeof raw === 'object') return cloneSettings(raw, core);
        }
      } catch (err) {
        /* fall through to defaults */
      }
      return cloneSettings(DEFAULT_SETTINGS, core);
    }

    const store = atom({
      wait: null,
      model: null,
      settings: storedSettings(),
      // The real `agent.clarify_timeout` (seconds) once a config read has
      // answered, plus the last refresh/copy feedback for the settings page
      // to report. Both survive publish()/setSettings().
      clarifyTimeout: null,
      clarifyStatus: null,
    });

    function readState() {
      return store.get() || {
        wait: null,
        model: null,
        settings: cloneSettings(DEFAULT_SETTINGS),
        clarifyTimeout: null,
        clarifyStatus: null,
      };
    }

    function focusedId() {
      try {
        const src = (host && host.state && host.state.focusedSessionId) || null;
        if (src && isFn(src.get)) {
          const v = src.get();
          return v == null || v === '' ? null : String(v);
        }
      } catch (err) {
        /* no focus information available */
      }
      return null;
    }

    function persistSettings(next) {
      try {
        if (ctx && ctx.storage && isFn(ctx.storage.set)) ctx.storage.set('settings', next);
      } catch (err) {
        /* storage is best effort */
      }
    }

    function presetSlots(name) {
      const presets = core.PRESETS || {};
      const entry = presets[name];
      if (entry && Array.isArray(entry.slots) && entry.slots.length === 4) return entry.slots.slice(0, 4);
      return null;
    }

    function normalizeSettings(patch) {
      const prev = readState().settings || cloneSettings(DEFAULT_SETTINGS, core);
      const merged = Object.assign({}, prev, patch || {});
      const next = cloneSettings(merged, core);
      if (patch && patch.preset && !patch.slots) {
        const fromPreset = presetSlots(next.preset);
        if (fromPreset) next.slots = fromPreset;
      }
      if (patch && patch.sendPreset && !patch.sendSlots) {
        const fromSendPreset = presetSlots(next.sendPreset);
        if (fromSendPreset) next.sendSlots = fromSendPreset;
      }
      if (next.preset !== 'custom' && core.PRESETS && !core.PRESETS[next.preset]) {
        next.preset = core.DEFAULT_PRESET || DEFAULT_SETTINGS.preset;
      }
      if (next.sendPreset !== 'custom' && core.PRESETS && !core.PRESETS[next.sendPreset]) {
        next.sendPreset = core.DEFAULT_PRESET || DEFAULT_SETTINGS.sendPreset;
      }
      const secs = Number(next.timeoutSec);
      next.timeoutSec = Number.isFinite(secs) && secs >= 0 ? Math.min(secs, 86400) : DEFAULT_SETTINGS.timeoutSec;
      return next;
    }

    function fallbackFraction(wait, at) {
      if (wait.endsAt == null) return null;
      const span = wait.endsAt - wait.startedAt;
      if (!(span > 0)) return 0;
      const left = (wait.endsAt - at) / span;
      return Math.max(0, Math.min(1, left));
    }

    function fallbackClock(ms) {
      const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
      const h = Math.floor(total / 3600);
      const m = Math.floor((total % 3600) / 60);
      const s = total % 60;
      const two = (n) => (n < 10 ? '0' + n : String(n));
      return h > 0 ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s);
    }

    function fallbackChipText(wait, at) {
      const titles = { clarify: 'Waiting on you', approval: 'Approval needed', generic: 'Waiting on you', gate: 'Waiting on you', busy: 'Working', idle: 'Idle' };
      const tone = wait.endsAt == null
        ? 'ok'
        : fallbackFraction(wait, at) <= 0.25
          ? 'danger'
          : fallbackFraction(wait, at) <= 0.5
            ? 'warn'
            : 'ok';
      return {
        title: titles[wait.kind] || titles.generic,
        detail: wait.reason || '',
        time: wait.kind === 'idle'
          ? ''
          : wait.endsAt != null
            ? fallbackClock(wait.endsAt - at)
            : wait.kind === 'busy'
              ? fallbackClock(at - wait.startedAt)
              : 'waiting ' + fallbackClock(at - wait.startedAt),
        fraction: fallbackFraction(wait, at),
        tone,
      };
    }

    function buildModel(wait, settings) {
      if (!wait) return null;
      const at = now();
      const fraction = wait.endsAt != null
        ? (isFn(core.remainingFraction) ? core.remainingFraction(wait.startedAt, wait.endsAt, at) : fallbackFraction(wait, at))
        : null;
      const text = isFn(core.chipText) ? core.chipText(wait, at) : fallbackChipText(wait, at);
      if (wait.kind === 'idle' && settings.showIdleTimer) {
        const elapsed = wait.startedAt != null ? Math.max(0, at - wait.startedAt) : 0;
        text.time = isFn(core.formatClock) ? core.formatClock(elapsed) : fallbackClock(elapsed);
      }
      let color = 'accent';
      let sendColor = 'accent';
      if (wait.kind === 'idle') {
        color = settings.idleColor || 'accent';
        sendColor = settings.idleColor || 'accent';
      } else if (wait.kind === 'busy') {
        color = settings.workingColor || 'accent';
        sendColor = settings.workingColor || 'accent';
      } else if (isFn(core.slotColor)) {
        const bandFrac = fraction == null ? 1 : fraction;
        try {
          color = core.slotColor(settings.slots, bandFrac);
          sendColor = core.slotColor(settings.sendSlots || settings.slots, bandFrac);
        } catch (err) {
          color = 'accent';
          sendColor = 'accent';
        }
      }
      return Object.assign({}, text, {
        kind: wait.kind,
        startedAt: wait.startedAt,
        endsAt: wait.endsAt,
        reason: wait.reason || '',
        fraction: fraction == null ? null : fraction,
        color: color,
        sendColor: sendColor,
        source: wait.source,
        onDismiss: dismissCurrent,
      });
    }

    function isLive(wait) {
      if (!wait) return false;
      if (wait.expiresAt != null && now() >= wait.expiresAt) return false;
      if (wait.endsAt == null) return true;
      return now() < wait.endsAt;
    }

    function pickActive(settings) {
      if (preview && isLive(preview)) return preview;
      const focus = focusedId();
      let best = null;
      waits.forEach((w) => {
        if (focus && w.sessionId && w.sessionId !== focus) return;
        if (!best || w.startedAt >= best.startedAt) best = w;
      });
      if (best) return best;
      if (generic && (!focus || generic.sessionId === focus)) return generic;
      const s = settings || readState().settings || DEFAULT_SETTINGS;
      if (s.enabled && s.chatChip && s.idleAnim && s.idleAnim !== 'none' && !idleDismissed) {
        if (idleStartedAt == null) idleStartedAt = now();
        return {
          promptId: '__idle__',
          kind: 'idle',
          source: 'idle',
          startedAt: idleStartedAt,
          endsAt: null,
          reason: '',
          sessionId: focus,
          choices: null,
        };
      }
      return null;
    }

    function ensureTicker(on) {
      if (on && !ticker) {
        ticker = every(onTick, TICK_MS);
      } else if (!on && ticker != null) {
        clearEvery(ticker);
        ticker = null;
      }
    }

    function publish() {
      const focus = focusedId();
      if (focus !== lastFocused) {
        lastFocused = focus;
        if (generic && generic.sessionId !== focus) generic = null;
        if (pollDismissed && pollDismissed.sessionId !== focus) pollDismissed = null;
        if (preview && preview.sessionId && preview.sessionId !== focus) preview = null;
        idleDismissed = false;
        idleStartedAt = null;
      }
      if (preview && ((preview.endsAt != null && now() >= preview.endsAt) || (preview.expiresAt != null && now() >= preview.expiresAt))) {
        preview = null;
      }

      const current = readState();
      const activeSettings = current.settings || DEFAULT_SETTINGS;
      const wait = pickActive(activeSettings);
      if (wait && wait.kind !== 'idle') {
        idleDismissed = false;
        idleStartedAt = null;
      }
      const model = buildModel(wait, activeSettings);
      if (model) {
        model.workingAnim = activeSettings.workingAnim;
        model.workingColor = activeSettings.workingColor;
        model.sendWorkingAnim = activeSettings.sendWorkingAnim;
        model.idleAnim = activeSettings.idleAnim;
        model.idleColor = activeSettings.idleColor;
        model.waitingAnim = activeSettings.waitingAnim;
        model.chipAnimSize = activeSettings.chipAnimSize;
        model.chipAnimSide = activeSettings.chipAnimSide;
        model.chipTimerSide = activeSettings.chipTimerSide;
        model.showWaitingTimer = activeSettings.showWaitingTimer !== false;
        model.showWorkingTimer = activeSettings.showWorkingTimer !== false;
        model.showIdleTimer = activeSettings.showIdleTimer === true;
        model.showChipDot = activeSettings.showChipDot !== false;
        model.showChipStatus = activeSettings.showChipStatus !== false;
        model.showChipDetail = activeSettings.showChipDetail !== false;
        model.showChipAnim = activeSettings.showChipAnim !== false;
        model.showChipDismiss = activeSettings.showChipDismiss !== false;
      }
      const next = {
        wait: wait,
        model: model,
        settings: activeSettings,
        clarifyTimeout: current.clarifyTimeout != null ? current.clarifyTimeout : null,
        clarifyStatus: current.clarifyStatus || null,
      };
      if (current.wait !== next.wait || current.model !== next.model) store.set(next);
      const anyPlacement = activeSettings.enabled !== false &&
        (activeSettings.chatChip !== false || activeSettings.sendRing !== false);
      const shouldTick = !!wait && (anyPlacement || wait.source === 'preview');
      ensureTicker(shouldTick);
      return next;
    }

    function onTick() {
      if (disposed) return;
      publish();
    }

    function dismissCurrent() {
      if (preview) {
        preview = null;
        publish();
        return;
      }
      const active = pickActive();
      if (active && active.source === 'event') waits.delete(active.promptId);
      else if (active && active.source === 'poll') {
        pollDismissed = { sessionId: active.sessionId, kind: active.kind };
        generic = null;
      } else if (active && active.source === 'idle') idleDismissed = true;
      publish();
    }

    function eventPayload(evt) {
      const e = evt && typeof evt === 'object' ? evt : {};
      const payload = e.payload && typeof e.payload === 'object' ? e.payload : e;
      const sessionId = e.sessionId != null
        ? e.sessionId
        : e.session_id != null
          ? e.session_id
          : payload.session_id != null
            ? payload.session_id
            : payload.sessionId != null
              ? payload.sessionId
              : null;
      return { payload: payload, sessionId: sessionId == null ? null : String(sessionId) };
    }

    function handleEvent(type, evt) {
      if (!type) return null;
      const parsed = eventPayload(evt);
      const payload = parsed.payload;
      const sessionId = parsed.sessionId;
      const promptId = payload.prompt_id != null
        ? payload.prompt_id
        : payload.promptId != null
          ? payload.promptId
          : null;

      if (EVENT_TYPES.indexOf(type) >= 0 && SETTLE_TYPES[type]) {
        const startedAt = now();
        const rawTimeout = payload.timeout_s != null ? payload.timeout_s : payload.timeoutS;
        const timeout = Number(rawTimeout);
        const hasDeadline = Number.isFinite(timeout) && timeout > 0;
        const kind = SETTLE_TYPES[type];
        const reason = payload.question != null
          ? String(payload.question)
          : payload.command != null
            ? String(payload.command)
            : payload.description != null
              ? String(payload.description)
              : payload.title != null
                ? String(payload.title)
                : '';
        const id = promptId != null ? String(promptId) : '__evt_' + ++seq;
        // The gateway replays control events on reconnect, so the same prompt_id can
        // arrive more than once. Keep the original clock: adopting the replay time
        // would restart a countdown the user is already watching.
        const seen = waits.get(id);
        const origin = seen && seen.startedAt != null ? seen.startedAt : startedAt;
        waits.set(id, {
          promptId: id,
          kind: kind,
          source: 'event',
          startedAt: origin,
          endsAt: hasDeadline ? origin + Math.round(timeout * 1000) : null,
          reason: reason,
          sessionId: sessionId != null ? sessionId : (seen ? seen.sessionId : null),
          choices: Array.isArray(payload.choices) ? payload.choices.slice() : null,
        });
        if (generic && (!sessionId || generic.sessionId === sessionId)) generic = null;
      } else if (type === 'clarify.settled' || type === 'approval.settled') {
        if (promptId != null) {
          // Settled names its prompt; clearing by session too would cancel a
          // different prompt that is still open in the same chat.
          waits.delete(String(promptId));
        } else if (sessionId) {
          Array.from(waits.keys()).forEach((key) => {
            const w = waits.get(key);
            if (w && w.sessionId === sessionId) waits.delete(key);
          });
        } else {
          waits.clear();
        }
      }
      publish();
      return readState();
    }

    function bindEvents() {
      // ctx.onEvent is the tracked seam: the host removes the listener on
      // unload/reload/disable. host.onEvent is its untracked twin, kept only as
      // a fallback for older hosts.
      const on = isFn(ctx && ctx.onEvent) ? ctx.onEvent : isFn(host.onEvent) ? host.onEvent : null;
      if (!on) return;
      EVENT_TYPES.forEach((type) => {
        let off = null;
        try {
          off = on(type, (evt) => handleEvent(type, evt));
        } catch (err) {
          off = null;
        }
        if (isFn(off)) eventOffs.push(off);
      });
    }

    function bindFocus() {
      try {
        const src = (host && host.state && host.state.focusedSessionId) || null;
        if (src && isFn(src.subscribe)) {
          const off = src.subscribe(() => {
            if (!disposed) publish();
          });
          if (isFn(off)) focusOff = off;
        }
      } catch (err) {
        focusOff = null;
      }
    }

    function hasFocusedEventWait(focus) {
      let found = false;
      waits.forEach((w) => {
        if (focus && w.sessionId && w.sessionId !== focus) return;
        found = true;
      });
      return found;
    }

    function pollOnce() {
      const s = readState().settings || DEFAULT_SETTINGS;
      if (!s.enabled || (!s.chatChip && !s.sendRing)) return Promise.resolve(null);
      const focus = focusedId();
      if (!focus) return Promise.resolve(null);
      // Only an event-derived wait outranks the poll: it carries a real deadline.
      // A poll-derived wait must not suppress the next poll, or a gate would never
      // notice that it had been answered.
      if (hasFocusedEventWait(focus)) {
        const hadGeneric = !!(generic && generic.sessionId === focus);
        if (hadGeneric) generic = null;
        if (hadGeneric || focus !== lastFocused || !readState().wait) publish();
        return Promise.resolve(null);
      }
      let req = null;
      try {
        req = host.request('session.active_list', {});
      } catch (err) {
        return Promise.resolve(null);
      }
      return Promise.resolve(req)
        .then((res) => {
          if (disposed || focusedId() !== focus) return null;
          const sessions = res && Array.isArray(res.sessions) ? res.sessions : [];
          const row = sessions.filter((s) => s && String(s.id) === focus)[0] || null;
          const status = row ? String(row.status) : '';
          const waiting = status === 'waiting';
          const busy = status === 'working';

          if (waiting) {
            if (pollDismissed && pollDismissed.sessionId === focus && pollDismissed.kind === 'gate') {
              generic = null;
            } else {
              if (pollDismissed && pollDismissed.sessionId === focus) pollDismissed = null;
              // A gate with a deadline: full ring, fading counter-clockwise from 12
              // at one percent per percent of the configured duration.
              const span = Number((readState().settings || DEFAULT_SETTINGS).timeoutSec) * 1000;
              if (!generic || generic.sessionId !== focus || generic.kind !== 'gate') {
                const at = now();
                generic = {
                  promptId: '__gate__',
                  kind: 'gate',
                  source: 'poll',
                  startedAt: at,
                  endsAt: Number.isFinite(span) && span > 0 ? at + span : null,
                  reason: '',
                  sessionId: focus,
                  choices: null,
                };
              }
            }
          } else if (busy) {
            if (pollDismissed && pollDismissed.sessionId === focus && pollDismissed.kind === 'busy') {
              generic = null;
            } else {
              if (pollDismissed && pollDismissed.sessionId === focus) pollDismissed = null;
              // A live turn. An approval never leaves this state, so this is the only
              // way to show anything for one: spin, no deadline, no action needed.
              if (!generic || generic.sessionId !== focus || generic.kind !== 'busy') {
                generic = {
                  promptId: '__busy__',
                  kind: 'busy',
                  source: 'poll',
                  startedAt: now(),
                  endsAt: null,
                  reason: '',
                  sessionId: focus,
                  choices: null,
                };
              }
            }
          } else {
            if (pollDismissed && pollDismissed.sessionId === focus) pollDismissed = null;
            if (generic && generic.sessionId === focus) generic = null;
          }
          publish();
          return readState();
        })
        .catch(() => null);
    }

    function startPoll() {
      if (poller != null) return;
      poller = every(() => {
        if (disposed) return;
        pollOnce();
      }, POLL_MS);
    }

    function unmount(key) {
      const off = mounts.get(key);
      if (off) {
        try {
          off();
        } catch (err) {
          /* disposer errors are non-fatal */
        }
        mounts.delete(key);
      }
    }

    function contribute(id, cfg) {
      let res = null;
      try {
        res = ctx.register(Object.assign({ id: id }, cfg));
      } catch (err) {
        res = null;
      }
      if (isFn(res)) return res;
      return () => {
        try {
          if (isFn(ctx.unregister)) ctx.unregister(id);
          else if (isFn(ctx.remove)) ctx.remove(id);
        } catch (err) {
          /* nothing else to release */
        }
      };
    }

    function mount(key, id, cfg) {
      unmount(key);
      mounts.set(key, contribute(id, cfg));
    }

    // A contribution's `render` runs once per area snapshot, so a view that read
    // the store directly would freeze at first paint. Each surface mounts a
    // component that subscribes to the store, so the timer actually ticks.
    function live(view) {
      const Live = function WaitTimerLive() {
        return view(useValue(store));
      };
      Live.displayName = 'WaitTimerLive';
      return () => jsx(Live, {});
    }

    function chipView(s) {
      if (!s || !s.settings || !s.settings.enabled || !s.settings.chatChip) return null;
      if (!s.wait || !s.model || !isFn(ui.ChatChip)) return null;
      return jsx(ui.ChatChip, { model: s.model });
    }

    function ringView(s) {
      if (!s || !s.settings || !s.settings.enabled || !s.settings.sendRing) return null;
      if (!s.wait || !s.model || !isFn(ui.SendRing)) return null;
      if (s.model.kind === 'idle') return null;
      if (s.model.kind === 'busy' && (!s.settings.sendWorkingAnim || s.settings.sendWorkingAnim === 'none')) {
        return null;
      }
      return jsx(ui.SendRing, { model: s.model });
    }

    function settingsView(s) {
      if (!isFn(ui.SettingsPage)) return null;
      return jsx(ui.SettingsPage, {
        settings: (s && s.settings) || cloneSettings(DEFAULT_SETTINGS),
        setSettings: setSettings,
        preview: previewWait,
        previewWorking: previewWorking,
        state: s,
        clarifyTimeout: s && s.clarifyTimeout != null ? s.clarifyTimeout : null,
        clarifyStatus: (s && s.clarifyStatus) || null,
        // The live wait model, so the settings page can show the chip itself:
        // a preview (or a real prompt) started from here has no composer on
        // screen to paint onto, and would otherwise look like nothing happened.
        previewModel: s && s.model ? s.model : null,
        onRefreshClarifyTimeout: refreshClarifyTimeoutFromPage,
        onCopyClarifyCommand: copyClarifyCommand,
      });
    }

    function mountStyle() {
      if (styleEl || !isFn(ui.STYLE)) return;
      try {
        if (typeof document === 'undefined' || !document.head || !isFn(document.createElement)) return;
        const node = ui.STYLE();
        const css = node && node.props && node.props.dangerouslySetInnerHTML && node.props.dangerouslySetInnerHTML.__html;
        if (typeof css !== 'string' || !css) return;
        const el = document.createElement('style');
        if (isFn(el.setAttribute)) el.setAttribute('data-wt-style', 'hermes-timeout-meter');
        el.textContent = css;
        if (isFn(document.head.append)) document.head.append(el);
        else if (isFn(document.head.appendChild)) document.head.appendChild(el);
        styleEl = el;
      } catch (e) { /* best effort */ }
    }

    function unmountStyle() {
      if (!styleEl) return;
      try {
        if (isFn(styleEl.remove)) styleEl.remove();
        else if (styleEl.parentNode && isFn(styleEl.parentNode.removeChild)) {
          styleEl.parentNode.removeChild(styleEl);
        }
      } catch (e) { /* best effort */ }
      styleEl = null;
    }

    function reconcile() {
      const s = readState().settings || cloneSettings(DEFAULT_SETTINGS);
      if (!s.enabled || !s.chatChip) unmount('chip');
      else if (!mounts.has('chip')) {
        mount('chip', 'chip', {
          area: AREA_TOP,
          order: 25,
          title: 'Hermes Timeout Meter',
          data: { placement: 'chatChip' },
          render: live(chipView),
        });
      }
      if (!s.enabled || !s.sendRing) unmount('ring');
      else if (!mounts.has('ring')) {
        mount('ring', 'ring', {
          area: AREA_ACTIONS,
          order: 25,
          title: 'Hermes Timeout Meter ring',
          data: { placement: 'sendRing' },
          render: live(ringView),
        });
      }
    }

    function setSettings(patch) {
      const next = normalizeSettings(patch);
      if (patch && Object.prototype.hasOwnProperty.call(patch, 'idleAnim')) {
        idleDismissed = false;
        idleStartedAt = null;
      }
      const current = readState();
      store.set({
        wait: current.wait,
        model: current.model,
        settings: next,
        clarifyTimeout: current.clarifyTimeout != null ? current.clarifyTimeout : null,
        clarifyStatus: current.clarifyStatus || null,
      });
      persistSettings(next);
      reconcile();
      publish();
      return next;
    }

    /* ---------------------------------------------------------- clarify timeout
     * The real deadline is `agent.clarify_timeout` in Hermes config. The
     * plugin's own `timeoutSec` is only its fade for poll-derived gates, so
     * the two must agree or the ring empties before (or after) the question
     * actually times out. This plugin only READS the value: a dedicated
     * config.get key when the core offers one, falling back to the
     * effective config from key=full on older cores. It never writes
     * Hermes config — the settings page displays the value and the exact
     * `hermes config set` command for the user to run themselves, with
     * copy/refresh buttons. */

    function normalizeClarifyTimeout(value) {
      if (isFn(core.normalizeTimeoutSec)) return core.normalizeTimeoutSec(value);
      if (value === null || value === undefined || typeof value === 'boolean') return null;
      if (typeof value === 'string' && value.trim() === '') return null;
      const n = Number(value);
      if (!Number.isFinite(n)) return null;
      if (n <= 0) return 0;
      return Math.min(86400, Math.trunc(n));
    }

    function extractClarifyTimeout(cfg) {
      if (isFn(core.clarifyTimeoutFromConfig)) return core.clarifyTimeoutFromConfig(cfg);
      if (!cfg || typeof cfg !== 'object') return null;
      const legacySection = cfg.clarify && typeof cfg.clarify === 'object' ? cfg.clarify : null;
      const agentSection = cfg.agent && typeof cfg.agent === 'object' ? cfg.agent : null;
      const legacy = legacySection ? legacySection.timeout : undefined;
      const agent = agentSection ? agentSection.clarify_timeout : undefined;
      if ((legacy === undefined || legacy === null) && (agent === undefined || agent === null)) {
        return agentSection || legacySection ? 90 : null;
      }
      const n = normalizeClarifyTimeout(legacy != null ? legacy : agent);
      return n === null ? 90 : n;
    }

    function commitClarifyTimeout(n, status) {
      const current = readState();
      const settings = normalizeSettings({ timeoutSec: n });
      store.set({
        wait: current.wait,
        model: current.model,
        settings: settings,
        clarifyTimeout: n,
        clarifyStatus: status || null,
      });
      persistSettings(settings);
      reconcile();
      publish();
      return settings;
    }

    function refreshClarifyTimeout() {
      if (disposed) return Promise.resolve(null);
      const reqId = ++clarifyReqSeq;
      const stale = () => disposed || reqId !== clarifyReqSeq;
      // Preferred source: this plugin's own backend route
      // (dashboard/plugin_api.py, GET /clarify-timeout) — the only door that
      // serves the real value on stock Desktop, whose canonical owner
      // projects config.get down to presentation keys and refuses unknown
      // ones. Absent backend (standalone install, older host) it errors or
      // answers nothing usable and we fall through to config.get below.
      const fromBackend = () => {
        if (!ctx || !isFn(ctx.rest)) return Promise.resolve(null);
        let req;
        try {
          req = ctx.rest('/clarify-timeout', { timeoutMs: 5000 });
        } catch (err) {
          return Promise.resolve(null);
        }
        return Promise.resolve(req)
          .then((res) => {
            if (stale() || !res || res.error) return null;
            const raw = res.value;
            if (raw === null || raw === undefined || raw === '') return null;
            const n = normalizeClarifyTimeout(raw);
            if (n === null) return null;
            commitClarifyTimeout(n, readState().clarifyStatus);
            return n;
          })
          .catch(() => null);
      };
      const fromConfigRpc = () => {
        if (!isFn(host.request)) return Promise.resolve(null);
        const fromFull = () => Promise.resolve()
          .then(() => host.request('config.get', { key: 'full' }))
          .then((full) => {
            if (stale()) return null;
            const n = extractClarifyTimeout(full && full.config);
            if (n === null) return null;
            commitClarifyTimeout(n, readState().clarifyStatus);
            return n;
          })
          .catch(() => null);
        let first;
        try {
          first = host.request('config.get', { key: 'clarify_timeout' });
        } catch (err) {
          first = Promise.reject(err);
        }
        return Promise.resolve(first)
          .then((res) => {
            if (stale()) return null;
            const raw = res && res.value;
            const n = raw === null || raw === undefined || raw === '' ? null : normalizeClarifyTimeout(raw);
            if (n !== null) {
              commitClarifyTimeout(n, readState().clarifyStatus);
              return n;
            }
            return fromFull();
          })
          .catch(() => fromFull());
      };
      return fromBackend().then((n) => {
        if (n !== null || stale()) return n;
        return fromConfigRpc();
      });
    }

    function setClarifyStatus(status) {
      if (disposed) return readState();
      const current = readState();
      store.set({
        wait: current.wait,
        model: current.model,
        settings: current.settings,
        clarifyTimeout: current.clarifyTimeout != null ? current.clarifyTimeout : null,
        clarifyStatus: status || null,
      });
      return readState();
    }

    function refreshClarifyTimeoutFromPage() {
      return refreshClarifyTimeout().then((n) => {
        if (disposed) return n;
        if (n === null) {
          const fallback = (readState().settings || DEFAULT_SETTINGS).timeoutSec;
          setClarifyStatus({
            state: 'error',
            message: 'Could not read Hermes config yet — still using the local fallback of ' + fallback + 's.',
          });
        } else {
          setClarifyStatus({
            state: 'copied',
            message: 'Updated from Hermes config: agent.clarify_timeout = ' + n + 's.',
          });
        }
        return n;
      });
    }

    function copyClarifyCommand() {
      const current = readState();
      const known = current.clarifyTimeout != null ? current.clarifyTimeout : null;
      const n = known !== null ? known : (current.settings ? current.settings.timeoutSec : DEFAULT_SETTINGS.timeoutSec);
      const command = 'hermes config set agent.clarify_timeout ' + n;
      const os = ctx && ctx.os ? ctx.os : null;
      if (!os || !isFn(os.writeClipboard)) {
        setClarifyStatus({
          state: 'error',
          message: 'Copy is not available here. Run yourself: ' + command,
        });
        return Promise.resolve(false);
      }
      return Promise.resolve()
        .then(() => os.writeClipboard(command))
        .then((ok) => {
          if (disposed) return !!ok;
          setClarifyStatus(ok
            ? { state: 'copied', message: 'Copied: ' + command }
            : { state: 'error', message: 'Copy failed. Run yourself: ' + command });
          return !!ok;
        })
        .catch(() => {
          if (!disposed) {
            setClarifyStatus({ state: 'error', message: 'Copy failed. Run yourself: ' + command });
          }
          return false;
        });
    }

    function toggleFlag(flag) {
      const s = readState().settings || DEFAULT_SETTINGS;
      return setSettings({ [flag]: !s[flag] });
    }

    function previewWait(seconds) {
      const span = Number(seconds);
      const ms = Number.isFinite(span) && span > 0 ? span * 1000 : PREVIEW_MS;
      const at = now();
      preview = {
        promptId: '__preview__',
        kind: 'generic',
        source: 'preview',
        startedAt: at,
        endsAt: at + ms,
        reason: 'Preview wait',
        sessionId: focusedId(),
        choices: null,
      };
      publish();
      return readState();
    }

    function previewWorking(seconds) {
      const span = Number(seconds);
      const ms = Number.isFinite(span) && span > 0 ? span * 1000 : PREVIEW_MS;
      const at = now();
      preview = {
        promptId: '__preview_working__',
        kind: 'busy',
        source: 'preview',
        startedAt: at,
        endsAt: null,
        expiresAt: at + ms,
        reason: 'Preview working',
        sessionId: focusedId(),
        choices: null,
      };
      publish();
      return readState();
    }

    function paletteCommand(id, title, run) {
      // A palette row is a data contribution: the palette builds from
      // `data.label` and `data.run` (PaletteContribution) and silently drops a
      // row without a label, so the label has to live in `data`, not only in
      // the contribution `title`.
      return {
        id: id,
        area: AREA_PALETTE,
        title: title,
        data: { label: title, run: run },
      };
    }

    function registerSettings() {
      if (!isFn(ctx.registerSettingsPage)) return;
      try {
        const res = ctx.registerSettingsPage({
          id: 'meter',
          title: 'Hermes Timeout Meter',
          icon: 'watch',
          render: live(settingsView),
        });
        settingsPageDisposer = isFn(res) ? res : null;
      } catch (err) {
        settingsPageDisposer = null;
      }
    }

    function registerCommands() {
      mount('cmd-chip', 'toggle-chat-chip', paletteCommand(
        'toggle-chat-chip',
        'Hermes Timeout Meter: toggle chat chip',
        () => toggleFlag('chatChip')
      ));
      mount('cmd-ring', 'toggle-send-ring', paletteCommand(
        'toggle-send-ring',
        'Hermes Timeout Meter: toggle send ring',
        () => toggleFlag('sendRing')
      ));
      mount('cmd-preview', 'preview', paletteCommand(
        'preview',
        'Hermes Timeout Meter: preview a 15s wait',
        () => previewWait(15)
      ));
    }

    function start() {
      if (started || disposed) return api;
      started = true;
      mountStyle();
      bindEvents();
      bindFocus();
      registerSettings();
      registerCommands();
      reconcile();
      startPoll();
      publish();
      // Sync the fade to the real deadline once the config read answers;
      // until then the stored timeoutSec fallback stands.
      refreshClarifyTimeout();
      return api;
    }

    function stop() {
      if (disposed) return;
      disposed = true;
      started = false;
      ensureTicker(false);
      if (poller != null) {
        clearEvery(poller);
        poller = null;
      }
      while (eventOffs.length) {
        const off = eventOffs.pop();
        try {
          off();
        } catch (err) {
          /* ignore */
        }
      }
      if (focusOff) {
        try {
          focusOff();
        } catch (err) {
          /* ignore */
        }
        focusOff = null;
      }
      Array.from(mounts.keys()).forEach(unmount);
      if (settingsPageDisposer) {
        try {
          settingsPageDisposer();
        } catch (err) {
          /* ignore */
        }
        settingsPageDisposer = null;
      }
      unmountStyle();
      persistSettings(readState().settings);
      waits.clear();
      generic = null;
      pollDismissed = null;
      preview = null;
    }

    const api = {
      start: start,
      stop: stop,
      setSettings: setSettings,
      copyClarifyCommand: copyClarifyCommand,
      refreshClarifyTimeout: refreshClarifyTimeout,
      settings: () => readState().settings,
      preview: previewWait,
      previewWorking: previewWorking,
      __test: {
        state: readState,
        wait: () => readState().wait,
        model: () => readState().model,
        settings: () => readState().settings,
        clarifyTimeout: () => readState().clarifyTimeout,
        clarifyStatus: () => readState().clarifyStatus,
        copyClarifyCommand: copyClarifyCommand,
        refreshClarifyTimeout: refreshClarifyTimeout,
        refreshClarifyTimeoutFromPage: refreshClarifyTimeoutFromPage,
        emit: handleEvent,
        tick: onTick,
        poll: pollOnce,
        preview: previewWait,
        previewWorking: previewWorking,
        setSettings: setSettings,
        dismiss: dismissCurrent,
        focused: focusedId,
        pendingTimers: () => ({ ticker: ticker != null, poller: poller != null }),
        internals: () => ({ waits: waits.size, generic: !!generic, preview: !!preview }),
      },
    };

    return api;
  }

  return { create: create, DEFAULT_SETTINGS: DEFAULT_SETTINGS };
})();

export default WT_HOST;
