# Positioning the send-button ring

A decision record for the one place where this plugin reads Desktop markup, written for
catalog review (rule 8, "Desktop plugins stay inside the SDK surface").

## What the ring needs

The ring has to sit *around* the composer's send button, with the button's own size and
position: a 3 px halo centred on it, following layout changes (sash drags, window
resize, the control row wrapping at narrow widths).

## What the SDK offers

`COMPOSER_AREAS` gives slots above, below, before and after the message input, plus
`actions` and `leading` inside the composer's control row. None of them wraps or exposes
the send control itself. `actions` renders immediately *before* the send cluster in the
same flex row, so a contribution there is a sibling of the button, not a parent.

There is no documented way to ask the composer for the send button's box.

## What the code does

`SendRing` (in `src/ui.js`) renders a zero-size `position: relative` anchor in
`COMPOSER_AREAS.actions`, then measures the primary action button beside it (on Portal UI
the primary circle switches from `type="submit"` to `type="button"` while busy or when the
composer input is empty):

```js
btn = a.parentElement.querySelector('button[type="submit"]') ||
  a.parentElement.querySelector(
    'button.portal-composer-send, button.portal-composer-stop, button.portal-composer-talk'
  );
var rect = btn.getBoundingClientRect ? btn.getBoundingClientRect() : null;
var arect = a && a.getBoundingClientRect ? a.getBoundingClientRect() : null;
var size = Math.max(8, Math.round(rect.height) + 6);
var left = (rect.left + rect.width / 2) - arect.left - size / 2;
var top = (rect.top + rect.height / 2) - arect.top - size / 2;
```

The overlay it paints is `position: absolute` inside the anchor (`transform: translate(...)`),
`pointer-events: none`, `aria-hidden`, and lives in the plugin's own subtree.
`getBoundingClientRect()` is the only operation performed on the button.

## The rule this has to satisfy

Admission rule 8, quoted in full rather than spliced, so nothing rests on my elision. Line
wrapping is the only change, and the text was compared character for character against the
canonical file at the pinned commit below. The quote names `eval` and `new Function` because
the rule forbids them; a scanner reading this file may flag the match, and neither appears in
the plugin's code.

> **Desktop plugins stay inside the SDK surface.** A `desktop/plugin.js` runs in the Desktop
> renderer with the app's full authority (the loader isolates errors, not capabilities), so a
> listed one may only use the plugin SDK: no prototype patching of renderer or browser objects
> (`Storage.prototype.y =`, `Object.defineProperty(...prototype`), which reviewers check by
> hand (the lint does not); a bundled library setting fields on classes it declares itself
> (three.js and the like) is fine, no `eval`/`new Function`, no `import()` of anything but
> `@hermes/plugin-sdk` / `react` (app bundle chunks, blob or http URLs included), no script-tag
> injection, no reaching into the app's internal stores or its own markup (querying
> `data-slot` / `data-tour` / `data-sidebar` / `data-testid` elements from `document`, or a
> `document.body` MutationObserver, to restyle, hide, click or rewrite core UI). `hermes
> plugins validate` refuses these at admission (`desktop surface` check) and warns, for the
> reviewer, on raw `window.hermesDesktop` bridge calls and on the app's markup selected any
> other way (`[data-slot]`, `[data-tree-*]` in CSS text or `closest()`); a plugin that needs a
> capability the SDK lacks asks for an SDK hook instead of patching around it.

Where that text came from, and when:

| | |
| --- | --- |
| Developer Guide page | https://hermes-agent.nousresearch.com/docs/developer-guide/plugins/catalog-submission#admission-rules |
| Canonical rules file (pinned) | https://github.com/NousResearch/hermes-agent/blob/364f6582025d4c9c85690e1030924699f175b02d/plugin-catalog/README.md |
| Docs source for that page (pinned) | https://github.com/NousResearch/hermes-agent/blob/364f6582025d4c9c85690e1030924699f175b02d/apps/docs/content/en/developer-guide/plugins/catalog-submission.md |
| Retrieved | 2026-12-18 |
| Checked against | Hermes Agent v1.0.6, commit `364f6582025d4c9c85690e1030924699f175b02d` |

The guide states that its rules section mirrors the canonical file word for word, with a
build test failing if the two drift apart, so the two links should always agree. Both were
fetched at the pinned commit while writing this. The rules are edited over time: re-read
them before trusting the table below, because this quote is a snapshot of one revision.

## Why this is not a rule 8 violation

Each clause of the rule quoted above, against what this code does:

| The rule forbids | This code |
| --- | --- |
| `data-slot` / `data-tour` / `data-sidebar` / `data-testid` selectors | plain `button[type="submit"]` with Portal primary button class fallback (`.portal-composer-send` / `.portal-composer-stop` / `.portal-composer-talk`) |
| selecting from `document` | scoped to the plugin's own `parentElement` |
| restyling, hiding, clicking or rewriting core UI | reads geometry, writes nothing |
| prototype patching, `eval`, `import()` of app chunks, `window.hermesDesktop` | none of them used |

`hermes plugins validate` reports `✓ desktop surface`, with no warning. The remaining
exposure is judgment: the clause "its own markup" is broader than the examples that follow
it, and the rule names "the app's markup selected any other way" as a warning category, which
a tag selector falls under even though the check stayed quiet.

## Failure mode

Deliberately soft. If the send control stops matching `button[type="submit"]` or Portal's
primary action classes (`.portal-composer-send`, `.portal-composer-stop`,
`.portal-composer-talk`) inside that row, `findButton()` returns null and the overlay hides
itself. The chip keeps working and nothing throws, so a core markup change costs the ring
and nothing else. There is no code path that mutates the button, so it cannot break sending.

## Disclosure text

Used in the README's "What it touches" section and in the catalog PR description:

> Measures the composer's primary action button (its bounding box, read-only, scoped to
> the `COMPOSER_AREAS.actions` row) to position the ring around it. It does not modify,
> click, restyle, or hide any part of the app.

## Possible resolutions

Recorded, not chosen. Either would remove the markup read entirely.

### 1. Fixed-size sibling ring

Draw a ring of known size in `COMPOSER_AREAS.actions` and stop measuring. No core DOM
access at all.

- Cost: the ring sits *beside* the send button rather than around it, so it becomes a
  second status indicator instead of the requested halo. Layout at narrow widths would
  need its own handling.
- Switch to it if: a reviewer declines the measurement, or the button markup changes in a
  way that cannot be followed stably.

### 2. Ask for an SDK seam

Request a composer slot that wraps or exposes the send control, for example a
`sendCluster` area whose contribution receives the button element or its rect. Then
detect the slot at runtime and keep the measurement only as a fallback.

- Cost: an upstream dependency before submission, and a fallback path to maintain.
- Benefit: fully inside the documented surface, and it is the remedy the catalog rules
  prefer ("a plugin that needs a capability the SDK lacks asks for an SDK hook instead of
  patching around it").
- Switch to it if: the plugin is asked to change before listing, or a second plugin needs
  the same geometry (which makes the case for the hook stronger).
