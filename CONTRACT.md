# Hermes Timeout Meter: desktop plugin build contract

A Hermes **desktop plugin** (`$HERMES_HOME/desktop-plugins/hermes-timeout-meter/plugin.js`) that shows an
animated countdown while the agent is blocked on a human.

Constraints that shape everything:

- The runtime file must be **one ESM file**, importing ONLY `@hermes/plugin-sdk`, `react`,
  `react/jsx-runtime`. No local imports and no JSX syntax: the file is not compiled, so build
  elements by calling `jsx(...)`.
- Never hardcode colors or backgrounds: resolve theme vars (`--ui-accent`, `--ui-green`,
  `--ui-yellow`, `--ui-red`, `--ui-text-secondary`, `--ui-stroke-secondary`, ...).
- Write source in `src/` for testability, then a build step concatenates into
  `desktop/plugin.js` (the catalog layout expects it beside `plugin.yaml`).
  Each `src/*.js` file is an IIFE assigned to a const and ends with `export default NAME;`
  so Node can import it directly for tests. The build strips that trailing export line.

## Semantics (already decided; do not redesign)

- **A wait** = the focused session is blocked on a human (clarify question, approval, password).
- **Sources**
  1. Gateway events, which carry both a deadline and a reason: `clarify.request`, `approval.request`,
     and
     `clarify.settled` / `approval.settled` to clear. Payload fields: `prompt_id`, `kind`,
     `question` | `command`/`description`, `choices`, and **`timeout_s`** (number, seconds;
     absent or <= 0 = unlimited).
  2. Poll fallback, covering password/sudo/vault prompts, which arrive as server-to-client
     requests and publish no gateway event. `host.request('session.active_list', {})` returns
     `{ sessions: [{ id, status }] }`; `status === 'waiting'` means the focused runtime id is
     blocked. Poll every 3000 ms, only while a session is focused. No reason, no deadline.
- **Ring geometry**: the ring starts FULL at 100% and **depletes** to empty at timeout. The
  remaining arc is a single color: the color of the current *band*. Bands are quarters of the
  remaining-time budget, each with its own color slot:

  | slot | band (remaining fraction) |
  |------|---------------------------|
  | 0 | 1.00 → 0.75 |
  | 1 | 0.75 → 0.50 |
  | 2 | 0.50 → 0.25 |
  | 3 | 0.25 → 0.00 |

  Color changes at the thresholds with a slow CSS transition (no per-quadrant pie slice).
- **Presets** (each sets all four slots; slots stay individually editable afterwards):

  | preset | slots |
  |--------|-------|
  | `solid`  | accent, accent, accent, accent |
  | `two`    | accent, accent, accent, red |
  | `three`  | green, yellow, yellow, red |
  | `four`   | accent, green, yellow, red **(default)** |

  A slot value is either a token name `accent|green|yellow|red` or a literal `#rrggbb`.
- **No deadline** (unlimited clarify, or generic password wait): do NOT fake a countdown. Ring
  stays full with a slow indeterminate march (animated dash offset) and shows **elapsed** time.
- **Placements** (independently toggleable, both default ON):
  - `chatChip`: a compact chip in `COMPOSER_AREAS.top` showing a tone dot, status label,
    the reason, mono time, an animated ring/indicator (12–48px, left/center/right), and a
    dismiss button, with per-state timer toggles and per-element show/hide toggles.
  - `sendRing`: a ring drawn AROUND the composer's primary action button.
- **Animation selectors** (three dropdowns in Settings):
  - `workingAnim`: loading animation shown when the agent is busy/thinking (indeterminate
    state), tinted by `workingColor` (token or `#rrggbb`). Options: `marching-ring`
    (default), `spinner`, `orbit`, `pulse-ring`, `bounce-dots`, plus 15 indicators in three
    families: 5×5 pixel-grid waves (`grid-sweep`, `grid-diagonal`, `grid-perimeter`,
    `grid-shimmer`, `grid-checker`), glowing plasma orbs (`orb-flare`, `orb-bands`,
    `orb-streaks`, `orb-halo`, `orb-radial`), and 3D particle spheres/orbitals
    (`dots-sparse`, `dots-mesh`, `dots-spiral`, `dots-bands`, `dots-orbital`).
  - `idleAnim`: optional animation shown when idle, offering `none` (default, off) plus
    every option in `WORKING_ANIMS`, tinted by `idleColor`.
  - `waitingAnim`: animation style for the countdown ring track. Options: `fade-ring`
    (default, standard faint track), `pulse-track` (track pulses opacity while arc
    depletes), `orbit-track` (8-dot track slowly orbits behind the depletion arc).
  Each animation is a self-contained inline SVG driven by the host's phase clock
  (`Date.now()`), so all animations advance together with the chip's ticker and
  repeated repaints do not restart CSS keyframes. Colour always goes through
  `resolveColor`. Settings shows a live preview beside each dropdown (`AnimPreview`)
  and the 15s band preview follows the selected waiting animation.
- **Separate send-ring customization**: `sendPreset`, `sendSlots`, and `sendWorkingAnim`
  configure the ring around the send button independently of the waiting ring's `preset` /
  `slots` and the chip's `workingAnim` / `idleAnim`; the host model carries both `color`
  and `sendColor`. `SendRing` never renders during `idle`, and during `working` (`busy`)
  it stays hidden by default (`sendWorkingAnim: 'none'`) unless the user picks one of the
  hollow perimeter ring animations (`marching-ring`, `spinner`, `orbit`, `pulse-ring`).
  In Settings, the **Ring around send** toggle and its customization section (**Working
  ring** selector, live `SendRingPreview`, preset row, and four band-colour controls) sit
  at the top of the page, and collapse/grey out when `sendRing` is false.

## File ownership

| file | owner | notes |
|------|-------|-------|
| `src/core.js`, `src/core.test.mjs` | **core agent** | pure logic + SVG string builder + animation generators |
| `src/ui.js`, `src/ui.test.mjs` | **ui agent** | React components via injected deps + style tag |
| `src/host.js`, `build.mjs`, `harness/` | **host agent** | ctx wiring, contributions, build, stubs |

Nobody edits another agent's files. Tests are `node --test`, no network, no npm installs.

## `src/core.js`: `WT_CORE` (pure, no DOM, no React)

```js
WT_CORE.PRESETS // { solid: {label:'Solid', slots:[...]}, two, three, four }
WT_CORE.DEFAULT_PRESET // 'four'
WT_CORE.TOKENS // ['accent','green','yellow','red']
WT_CORE.bandIndex(fraction)      // 4-band index; fraction clamped to [0,1]; 1.0 -> 0
WT_CORE.slotColor(slots, fraction) // -> slot value string for that band
WT_CORE.remainingFraction(startedAt, endsAt, nowMs) // -> clamped 0..1, null if no endsAt
WT_CORE.formatClock(ms)          // "8:42", "1:02:03", clamps negatives to "0:00"
WT_CORE.ringSvg(opts)            // -> SVG markup string (see below)
WT_CORE.chipText(wait, nowMs)    // -> { title, detail, time, fraction|null, tone }
```

`ringSvg({ size, stroke, gapDeg, fraction | null, color, trackColor, animate })`:
- viewBox `0 0 size size`, circle r = (size - stroke)/2, `fill=none`, `stroke-width=stroke`,
  `stroke-linecap=round`, rotate -90deg so 0° is 12 o'clock.
- **fraction null** means indeterminate: a full circle, a dash pattern covering ~30% of the
  circumference,
  plus a `<style>` keyframe animating `stroke-dashoffset` (only when `animate !== false`).
- **fraction 0..1** draws an arc sweeping CLOCKWISE from 12 o'clock covering `fraction * 360`
  degrees;
  the arc's end retreats counterclockwise as fraction drops (start point fixed at 12).
  Draw the depleted remainder as a faint `trackColor` track behind it.
- `color` is the already-resolved CSS color string. Return markup only; the caller mounts it.

**Injection guard (mandatory).** Slot colors are user-editable and end up inside SVG markup that is
mounted with `dangerouslySetInnerHTML`. `WT_CORE.resolveColor(value)` must therefore accept ONLY:
a token in `TOKENS`, which resolves to `var(--ui-accent)`, `var(--ui-green)`, `var(--ui-yellow)`,
or `var(--ui-red)`, or a string matching `/^#[0-9a-f]{6}$/i`. Anything else returns `var(--ui-accent)`. `ringSvg` must
apply `resolveColor` to `color` and `trackColor` itself, and reject any non-numeric geometry input
by clamping to sane bounds. Never interpolate a raw settings string into markup.

`chipText(wait, nowMs)` reads a `wait` shaped
`{ kind:'clarify'|'approval'|'generic'|'gate'|'busy'|'idle', startedAt, endsAt|null, reason }`.
- title: `Waiting on you` / `Approval needed` / `Working` / `Idle` per kind.
- detail: reason or `''`.
- time: `''` for `idle`, remaining `formatClock` when `endsAt`, `formatClock(elapsed)` for `busy`,
  else `'waiting ' + formatClock(elapsed)`.
- tone: `'danger'` when fraction <= 0.25, `'warn'` <= 0.5, else `'ok'`.

## `src/ui.js`: `WT_UI = WT_UI.create(deps)`

`WT_UI.create({ jsx, atom, useValue, ChevronIcon? /* optional */ })` returns:

- `SettingsPage({ settings, setSettings })` renders these controls:
  - switches for `chatChip` and `sendRing`
  - a preset row in the `SegmentedControl` style, as plain buttons with no imports
  - four color slots, each a token select plus a native `<input type="color">` when a hex is set
  - a live preview ring
  - a live preview beside each animation dropdown (`AnimPreview`: working loop and
    waiting countdown with the selected track animation)
  - a separate **Ring around send** section with a **Working ring** dropdown
    (`sendWorkingAnim`, default `'none'`, ring-only options plus live preview), a live
    send-button preview (`SendRingPreview`), its own preset row and four band-colour
    controls; collapsed and greyed out (`display:none`, reduced opacity, `aria-disabled`)
    while `sendRing` is off
  - `Test 15s wait` and `Test 15s working` buttons
  - chip layout controls (`chipAnimSide`, `chipAnimSize`, `chipTimerSide`), per-state timer
    switches (`showWaitingTimer`, `showWorkingTimer`, `showIdleTimer`), and per-element
    visibility switches (`showChipDot`, `showChipStatus`, `showChipDetail`, `showChipAnim`,
    `showChipDismiss`)
  - the clarify timeout: the real `agent.clarify_timeout` read back from Hermes
    config (host-supplied via `clarifyTimeout`/`clarifyStatus` props) displayed
    read-only, with the `hermes config set agent.clarify_timeout <seconds>` command
    for the user to run themselves plus Copy/Refresh actions. The page never writes
    Hermes config.

  Use plain elements only: `jsx('div', {...})` etc.
- `ChatChip({ model })` is a chip with a tone dot, `title`, `detail` (truncated), mono `time`, a
  mini ring (`chipAnimSize`, default 18px, mounted via `dangerouslySetInnerHTML`), and a dismiss
  `×` that calls `model.onDismiss`. It uses theme vars only: rounded, subtle border, sits flush.
- `SendRing({ model })` renders an element that (a) mounts a zero-size `position: relative` anchor
  span and (b) on mount and via `requestAnimationFrame` while active, finds the composer's primary
  button inside `ref.current?.parentElement` (`button[type="submit"]`, falling back to Portal's
  `button.portal-composer-send, button.portal-composer-stop, button.portal-composer-talk`),
  measures `getBoundingClientRect()` relative to the anchor, and renders a
  `position: absolute; pointer-events: none` SVG ring around it (size = button height + 6). Must
  not render when `model` is null, `model.kind === 'idle'`, `model.kind === 'busy'` with
  `sendWorkingAnim === 'none'`, or `document` is absent (test env). Clean up rAF/ResizeObserver
  on unmount.
- `STYLE()` returns a `jsx('style', { dangerouslySetInnerHTML })` tag carrying the keyframes,
  plugin-scoped `[data-wt-*]` rules, reduced-motion rules, and `transition: stroke 600ms ease`
  (mounted in `document.head` by `host.js` on `start()` and removed on `stop()`).
- All three must be safe to call as plain functions in tests. No hook beyond `useState`/`useRef`/
  `useEffect` is allowed; that trio comes from the injected deps and is stubbed in tests.

## `src/host.js`: `WT_HOST.create(ctx, deps)`

`deps = { host, jsx, atom, useValue, CORE, UI, areas }`. Returns `{ start, stop }`.

`start()`:
1. Load settings from `ctx.storage.get('settings', DEFAULT_SETTINGS)`.
   `DEFAULT_SETTINGS` includes `enabled`, `chatChip`, `sendRing`, `preset`, `slots`,
   `sendPreset`, `sendSlots`, `sendWorkingAnim`, `timeoutSec`, `workingAnim`, `workingColor`, `idleAnim`,
   `idleColor`, `waitingAnim`, `chipAnimSize`, `chipAnimSide`, `chipTimerSide`,
   `showWaitingTimer`, `showWorkingTimer`, `showIdleTimer`, `showChipDot`,
   `showChipStatus`, `showChipDetail`, `showChipAnim`, `showChipDismiss`. `timeoutSec` mirrors
   `agent.clarify_timeout`: after registering, resolve it via the plugin's backend
   route (`ctx.rest('/clarify-timeout')`, `dashboard/plugin_api.py`) when present,
   else `config.get` (dedicated `clarify_timeout` key, else `key=full`), and sync
   `timeoutSec` to it. The host only ever reads that value — it never writes
   Hermes config. (Future work: a dedicated core `clarify_timeout` getter in both
   config registries would let the backend route be dropped.)
2. Build one `atom` holding `{ wait, model, settings }`; a 120 ms interval recomputes `model`
   from `wait` (cheap; stop the interval when no wait is active).
3. `host.onEvent('clarify.request' | 'approval.request' | 'clarify.settled' | 'approval.settled')`:
   record `{ kind, startedAt: Date.now(), endsAt: timeout_s>0 ? startedAt + timeout_s*1000 : null,
   reason }` for the session that owns the prompt; clear on settled. Keep listeners' ids in a Map.
4. Poll `session.active_list` every 3000 ms; when the focused runtime id reports `waiting` and no
   event-derived wait exists, set a `generic` wait (count-up). When it stops reporting `waiting`,
   drop the generic wait.
5. Register contributions, skipping any whose toggle is off and re-registering when it changes:
   `COMPOSER_AREAS.top` mounts `ChatChip` and `COMPOSER_AREAS.actions` mounts `SendRing`,
   `ctx.registerSettingsPage({ id: 'meter', title:'Hermes Timeout Meter', render:… })`,
   two `PALETTE_AREA` commands: `Hermes Timeout Meter: toggle chat chip`, `Hermes Timeout Meter: toggle send ring`,
   plus `Hermes Timeout Meter: preview a 15s wait` (installs a fake `generic`/deadline wait for 15 s).
6. `ctx.onDispose`/`stop()` clears intervals, event/focus disposers, and persists settings.

## Verification each agent must run

`node --test src/<your>.test.mjs` must pass, and the printed output must be pasted in the summary.
Core: assert band boundaries at 1.0/0.7501/0.75/0.5/0.25/0.0001/0 and preset slot tables.
UI: assert `SettingsPage` tree contains four color inputs and both switches; `ChatChip` renders the
time text; `SendRing` returns no ring markup when `model` is null.
Host: assert `start()` registers exactly the areas/commands/settings page with the default settings,
and that a synthetic `clarify.request` with `timeout_s:600` produces a model whose fraction is 1.0
and whose deadline math is right (inject a fake clock or assert `endsAt - startedAt === 600000`).