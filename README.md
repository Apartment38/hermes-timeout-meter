# Hermes Timeout Meter

An animated timer for the Hermes desktop app that appears whenever the agent is
blocked waiting on a human: answering a clarifying question, approving a command,
or entering a password.

![The ring presets, the composer chip and the send button ring, rendered from the real components](docs/preview.png)

The image above is produced by `node scripts/preview.mjs`, which renders the actual
`src/core.js` and `src/ui.js` output into a page. It is not a mockup, and it is not a
screenshot of the app.

## What it shows

Two placements, each switched on and off independently:

| Placement | Where it appears | Default |
|---|---|---|
| Chat chip | A banner strip directly above the message input, in the chat column | on |
| Send ring | A ring drawn around the composer's send button | on |

The ring starts as a **full** circle. As the deadline approaches, its clockwise end
retreats back toward 12 o'clock, so the arc shrinks from the top-left and the last
sliver left sits at the top. The remaining arc is one colour: the colour of the band
the remaining fraction falls into.

| Band | Remaining time | Slot |
|---|---|---|
| 0 | 100% to 75% | 1 |
| 1 | 75% to 50% | 2 |
| 2 | 50% to 25% | 3 |
| 3 | 25% to 0% | 4 |

Colour changes at each threshold cross with a short fade, so the ring steps down
rather than snapping.

### Presets

Each preset writes all four slots. Afterwards every slot stays editable on its own.

| Preset | Slot 1 | Slot 2 | Slot 3 | Slot 4 |
|---|---|---|---|---|
| `solid` | accent | accent | accent | accent |
| `two` | accent | accent | accent | red |
| `three` | green | yellow | yellow | red |
| `four` (default) | accent | green | yellow | red |

A slot holds either a theme token (`accent`, `green`, `yellow`, `red`), one of the
built-in accent palette colours (`blue`, `purple`, `pink`, `crimson`, `orange`,
`bright yellow`, `bright green`, `cyan`, `white`), or a literal `#rrggbb`. Tokens
resolve to the app's theme variables, so the timer matches whatever theme is active;
editing any band colour automatically switches that ring's preset to **Custom**.

### No deadline

Clarify questions and approvals carry a deadline. When a wait has none, the plugin
does not invent one: the ring stays full with a slow marching dash and the chip shows
**elapsed** time instead of a countdown.

## Install

### From the repository

```bash
hermes plugins install Apartment38/hermes-timeout-meter --enable
```

The package lands in `$HERMES_HOME/plugins/hermes-timeout-meter/` with `plugin.yaml` and
`desktop/plugin.js`, and `--enable` turns the agent half on. One extra switch is needed:
a package's Desktop half ships opt-in, so enable it once in **Capabilities ▸ Plugins**.
After that the composer picks it up. If it does not, `⌘K` → **Reload desktop plugins**
forces a rescan.

The package also carries a read-only backend (`dashboard/plugin_api.py`) serving the
clarify timeout to the settings page (see “What it touches”). It is mounted only while
this plugin is in `plugins.enabled`, and the gateway imports it once at startup — so
after enabling (or updating) the backend, restart the Desktop app / gateway once for
the **Clarify timeout** row to read the real value on stock Desktop.

### Updating

```bash
hermes plugins check-updates        # read-only: what has a newer pin upstream
hermes plugins update hermes-timeout-meter    # re-clone the repository at its current HEAD
```

The Desktop half is re-copied whenever the package's `plugin.js` changes, so an update
reaches the composer without anyone touching `desktop-plugins/` by hand. `hermes plugins
auto-update` shows or sets unattended updates.

### From a checkout (development)

```bash
./install.sh          # build and install as a standalone desktop plugin
./install.sh --dry    # build only
```

The standalone install is JavaScript-only: there is no backend half in
`desktop-plugins/`, so the Clarify timeout row falls back to the `config.get` reads
(real value on a standalone `hermes serve`, honest local fallback on stock Desktop).
For the backend route, develop from a linked package checkout instead:

```bash
ln -s "$PWD" ~/.hermes/plugins/hermes-timeout-meter   # remove any standalone copy first
hermes plugins enable hermes-timeout-meter
# then restart the Desktop app once (backend imports at gateway startup),
# and enable the Desktop half in Capabilities ▸ Plugins if asked
./install.sh          # detects the link: builds, then leaves syncing to the app
```

This concatenates `src/` into `desktop/plugin.js` and copies it to
`$HERMES_HOME/desktop-plugins/hermes-timeout-meter/plugin.js`. The desktop app watches that
directory and loads new plugins within a few seconds, with hot reload on every later
save. Installed this way it is enabled immediately. If it does not appear, run `⌘K` →
**Reload desktop plugins**.

The script refuses to run while a package install owns the plugin, because that copy is
where upstream updates land. Pass `--force` to shadow it while testing locally, and note
that Electron stops adopting its own copy once the bytes diverge.

### Uninstall

`hermes plugins remove hermes-timeout-meter` for the package install. For the checkout install,
turn it off in **Settings → Plugins** and delete
`~/.hermes/desktop-plugins/hermes-timeout-meter/`.

## What it touches

Worth knowing before installing, in the terms the catalog asks plugins to disclose:

- **Reads session status through the app's own gateway connection.** Every 3 seconds
  while a chat is focused, it calls `session.active_list` to learn whether that chat's
  turn is waiting on you. This is a local call to the Hermes backend the app is already
  talking to; nothing leaves the machine and no third-party service is contacted.
- **Reads the clarify timeout from Hermes config, and never writes it.** On start (and
  when you click **Refresh from Hermes** in its settings page) it resolves
  `agent.clarify_timeout` — preferably through its own tiny backend route
  (`GET /api/plugins/hermes-timeout-meter/clarify-timeout`, `dashboard/plugin_api.py`),
  which reads the effective config server-side in the gateway process and returns
  only that one integer; otherwise via `config.get` (a dedicated `clarify_timeout`
  key when the core offers one, else the effective config `key=full`, from which only
  that value and the legacy `clarify.timeout` are used and the rest discarded).
  The backend is mounted only when this plugin is enabled in `plugins.enabled`, and
  it is read-only: no config writes from anywhere in the plugin. The ring's fade is
  synced to the real deadline. Changing the value is left to you:
  the settings page shows `hermes config set agent.clarify_timeout <seconds>` and a
  **Copy command** button that copies that command to your clipboard; the plugin
  itself issues no `config.set` and modifies no Hermes configuration.
- **Listens to two gateway events** (`clarify.request`, `approval.request`) and their
  settled counterparts, to get the deadline and the prompt text.
- **Measures the composer's primary action button** to position the ring around it: one
  read-only `getBoundingClientRect()` read scoped to the `COMPOSER_AREAS.actions` row
  (`button[type="submit"]`, falling back to Portal's primary button classes
  `.portal-composer-send` / `.portal-composer-stop` / `.portal-composer-talk`), taken
  only while a wait is active (or while working if a **Working ring** animation is enabled
  under **Ring around send**; never while idle). It does not modify, click, restyle, or
  hide any part of the app.
- **Mounts a small plugin-scoped stylesheet** (`<style data-wt-style="hermes-timeout-meter">`)
  into `document.head` while the plugin is active, styling only its own `[data-wt-*]`
  elements (ring stroke colour transitions, dismiss hover, keyframes, and reduced-motion
  rules). Removed cleanly when the plugin unloads or is disabled.
- **Stores its own settings** in the app's per-plugin storage (placement booleans,
  animation names including the optional send-button working ring `sendWorkingAnim`,
  working/idle overlay colours, separate preset + four colour slots for the waiting ring
  and the ring around send, chip animation size/position, timer position, per-state timer
  toggles, and per-element chip visibility toggles). No credentials, no other plugin's
  data, no files.
- **Injects animated SVG markup into the chip area, send ring, and its settings previews**
  when the agent is busy, waiting, or idle (when an idle animation is selected; and beside
  each animation dropdown, looping the selected working, idle, or waiting animation). The
  SVG for each animation type — including the 5×5 pixel-grid indicators, glowing plasma
  orbs, and 3D particle spheres/orbitals — is self-contained and mounted via
  `dangerouslySetInnerHTML`. All colour and geometry input goes through the
  `resolveColor` guard that only allows theme tokens (`accent`, `green`, `yellow`, `red`)
  or `#rrggbb` hex values; everything else falls back to `accent`.
- **No shell commands, no network fetches, no telemetry, no background processes.**
  Every timer and listener is registered through the plugin context and released when
  the plugin unloads or you disable it.

## Using it

Controls live in **Settings → Plugins → Hermes Timeout Meter**: the **Ring around send**
toggle and its customization section (an optional **Working ring** dropdown, defaulting to
**None (off)** with hollow ring-only options `Marching Ring`, `Spinner`, `Orbit`, and
`Pulse Ring`, plus a live send-button ring preview, preset, and four band colours,
independent of the waiting ring) sit at the top of the page; when **Ring around send** is
switched off, that section collapses to a greyed-out header with its controls hidden. Below
it sit the **Chat chip** switch, two preview buttons (**Test 15s wait** and
**Test 15s working**), chip layout controls (animation position `Left` / `Center` /
`Right`, animation size `12–48px`, timer position `Left` / `Right`), per-state timer
toggles (**Waiting timer**, **Working timer**, **Idle timer**), per-element chip visibility
toggles (**Status dot**, **Status text**, **Prompt detail**, **Chip animation**, **Dismiss
button**), and the **Clarify timeout** Hermes is actually using (`agent.clarify_timeout`,
read live from config) with the command to change it yourself plus **Copy command** and
**Refresh from Hermes** buttons — the plugin displays and follows the value; it never
changes Hermes config. The primary toggles and preview are also reachable from the command
palette, which matters most while a prompt is actually blocking the composer:

- `Hermes Timeout Meter: toggle chat chip`
- `Hermes Timeout Meter: toggle send ring`
- `Hermes Timeout Meter: preview a 15s wait`

The settings page also includes three dropdowns to choose **loading animations**: one for
when the agent is *working*, one for when it is *idle* (default **None (off)**, sharing
all the same animation options as working), and one for when it is *waiting* (countdown
ring track). Working and idle animations include 5 classic ring/dot indicators plus 15
indicators (5×5 pixel-grid waves, glowing plasma orbs, and 3D particle spheres/orbital
rings), each customizable with a theme-token or `#rrggbb` colour overlay. Each dropdown
has a live preview beside it: waiting animations apply to both the chip and the ring
around send, while working and idle animations render in the chat chip so filled graphics
never cover the send button (use **Working ring** under **Ring around send** to opt into
a hollow ring around the send/stop button while working).

The preview command is the fastest way to see the timer without waiting for a real
prompt.

Settings persist per profile through the plugin's own storage namespace. Defaults:

```json
{
  "enabled": true,
  "chatChip": true,
  "sendRing": true,
  "preset": "four",
  "slots": ["accent", "green", "yellow", "red"],
  "sendPreset": "four",
  "sendSlots": ["accent", "green", "yellow", "red"],
  "sendWorkingAnim": "none",
  "timeoutSec": 600,
  "workingAnim": "marching-ring",
  "workingColor": "accent",
  "idleAnim": "none",
  "idleColor": "accent",
  "waitingAnim": "fade-ring",
  "chipAnimSize": 18,
  "chipAnimSide": "right",
  "chipTimerSide": "right",
  "showWaitingTimer": true,
  "showWorkingTimer": true,
  "showIdleTimer": false,
  "showChipDot": true,
  "showChipStatus": true,
  "showChipDetail": true,
  "showChipAnim": true,
  "showChipDismiss": true
}
```

`timeoutSec` is the ring's local fade duration. When a config read answers, it is
overwritten with the real `agent.clarify_timeout` (and persisted), so on a normal
install the stored value simply mirrors Hermes config; 600 only stands in when no
config read has answered.

## When it counts as waiting

The plugin combines two signals, because not every prompt kind reaches the renderer
the same way.

| `session.active_list` status | What is drawn |
|---|---|
| `waiting` | a gate: the chip counts down and the ring starts full, then fades away counter-clockwise from 12 o'clock, one percent per percent of `timeoutSec`, gone when it elapses |
| `working` | a live turn: the chat chip plays the selected working animation (tinted by `workingColor`) under **Working**, with no deadline and no action needed; the send ring stays hidden unless a **Working ring** animation is selected under **Ring around send** |
| anything else | nothing when `idleAnim` is `none`; otherwise the chat chip plays the selected idle animation (tinted by `idleColor`) under **Idle** (the send ring never draws while idle) |

`working` is not specific to approvals. It is the state of any turn in progress, and it is
the only state an approval ever reports, so the spin is how approvals surface: measured on
2026-12-02, nineteen samples 400 ms apart during a held approval all returned `working`,
and no `approval.request` event was published. The same measurement found no
`clarify.request` while a clarify was open, which is why the gate's deadline comes from
`timeoutSec` — synced from the real `agent.clarify_timeout` by a config read — rather
than from the prompt.

A `clarify.request` or `approval.request` event, if one is ever published, still wins: it
carries the real `timeout_s`, and the matched `clarify.settled` / `approval.settled` event
clears the wait immediately. A timed wait that expires without a settle stays at empty
until the turn moves on, which is deliberate: the prompt is still on screen at that point.

Events are scoped to the focused chat, so a background session's prompt does not paint
a timer over the chat you are reading.

## Development

```
plugin.yaml    manifest: name, version, requires_hermes, license (catalog entry point)
dashboard/     plugin_api.py: read-only GET /clarify-timeout backend route (+ its tests)
desktop/
  plugin.js    the built bundle the Desktop renderer loads
src/core.js    pure logic: bands, presets, colour allowlist, SVG, clock formatting
src/ui.js      presentational components (chip, settings page, send ring)
src/host.js    state machine: events, poll, contributions, toggles, persistence
build.mjs      concatenates the three into the single-file bundle
harness/       stub-loader integration test against a mock plugin context
scripts/       preview.mjs renders the components to HTML
CONTRACT.md    the build spec the modules were written against
```

`src/` files are IIFE modules ending in `export default NAME` so Node can import them
directly in tests. The build strips that line and concatenates, because the app loads
one plain ESM file that may import only `@hermes/plugin-sdk`, `react` and
`react/jsx-runtime`. There is no source map and no compile step at load time, so JSX
syntax in the bundle would be a parse error.

```bash
node --test src/*.test.mjs          # logic, components, animations
node --test harness/integration.test.mjs   # register(), events, toggles
python3 -m unittest discover -s dashboard -p 'test_*.py'   # backend route
node scripts/preview.mjs            # writes preview.html
```

All three suites run on built-in test runners (`node --test` and Python `unittest`) with no
external dependencies.

### Tunables

| Value | Where | Meaning |
|---|---|---|
| `rect.height + 6` | `src/ui.js`, `SendRing` | Ring diameter relative to the button, so 3px of clearance on each side |
| `TICK_MS = 120` | `src/host.js` | How often the model is recomputed while a wait is active |
| `POLL_MS = 3000` | `src/host.js` | Fallback poll interval for prompts that publish no event |
| `PREVIEW_MS = 15000` | `src/host.js` | Length of the simulated wait (the settings preview ring loops over the same 15s, `PREVIEW_LOOP_MS` in `src/ui.js`) |

The ticker runs only while a wait exists, and every timer and event listener is
registered through the plugin context where the host provides one, so unloading the
plugin leaves nothing running.

## Known limits

- **No in-app visual check during development.** Packaged builds open no DevTools
  protocol port, so the composer's rendered output cannot be inspected from outside.
  Verification ran through the real components rendered to HTML, plus geometry checks,
  which is why `docs/preview.png` exists.
- **The chip is a composer banner, not part of the prompt card.** Plugins have no seam
  into the transcript's clarify card, so the nearest documented surface is the strip
  above the input.
- **An approval looks like any other busy turn.** Approvals report `status: "working"` and
  publish no event, so the rings spin under **Working** exactly as they do while the agent
  is thinking or running a tool. Nothing distinguishes the two.
- **The gate's fade uses the clarify timeout, not the prompt's own deadline.** The
  plugin resolves `agent.clarify_timeout` — preferably through its own read-only
  backend route, otherwise by `config.get` — and paces the fade to it, but
  deliberately never writes that setting: the settings page shows the value and the
  `hermes config set` command for you to run yourself. If no read answers, the local
  `timeoutSec` fallback (600 s) stands in, and the settings page says so.
- **Future work: a core read seam could replace the backend.** The backend route
  exists because stock Desktop's canonical owner projects `config.get key=full` to
  presentation keys and refuses unknown ones, so no plugin-facing RPC serves this
  value there. If Hermes grows a dedicated read-only `clarify_timeout` getter (in
  both the canonical owner and standalone registries, like `daybreak`), the plugin
  already tries that key as a fallback — the backend route could then be dropped
  and this plugin would need no server half at all.
- **One timer at a time.** Only the focused chat's wait is drawn. A prompt in another
  chat still shows in the sidebar's own status dot, and the timer follows you when you
  switch to that chat.

## License

MIT. See [LICENSE](LICENSE).
