/**
 * WT_CORE — pure timing / preset / color logic + SVG string builder for the Hermes Timeout Meter plugin.
 *
 * No DOM, no React, no imports, no clock reads: every time-dependent helper takes `nowMs`.
 * The build step strips the trailing `export default` line and concatenates this IIFE into
 * the single-file runtime, so nothing here may reference anything outside this closure.
 *
 * Colour values are user-editable and end up inside SVG mounted with dangerouslySetInnerHTML.
 * `resolveColor` is the only door into markup: token names in TOKENS or /^#[0-9a-f]{6}$/i,
 * everything else falls back to the accent token.
 */
const WT_CORE = (() => {
  'use strict';

  /** The four theme tokens a slot may name. */
  const TOKENS = ['accent', 'green', 'yellow', 'red'];

  const TOKEN_VAR = {
    accent: 'var(--ui-accent)',
    green: 'var(--ui-green)',
    yellow: 'var(--ui-yellow)',
    red: 'var(--ui-red)'
  };

  const FALLBACK_COLOR = TOKEN_VAR.accent;
  const DEFAULT_TRACK = 'var(--ui-stroke-secondary)';

  /** Presets write all four slots; slots stay individually editable afterwards. */
  const PRESETS = {
    solid: { label: 'Solid', slots: ['accent', 'accent', 'accent', 'accent'] },
    two: { label: 'Two', slots: ['accent', 'accent', 'accent', 'red'] },
    three: { label: 'Three', slots: ['green', 'yellow', 'yellow', 'red'] },
    four: { label: 'Four', slots: ['accent', 'green', 'yellow', 'red'] }
  };

  const DEFAULT_PRESET = 'four';

  const HEX_RE = /^#[0-9a-f]{6}$/i;

  /* ------------------------------------------------------------------ numbers */

  function isFiniteNumber(n) {
    return typeof n === 'number' && Number.isFinite(n);
  }

  function clamp(n, lo, hi) {
    return n < lo ? lo : n > hi ? hi : n;
  }

  function clamp01(n) {
    return clamp(n, 0, 1);
  }

  /** Round to 3 decimals and never emit "-0" or exponent notation. */
  function num(n) {
    const r = Math.round(n * 1000) / 1000;
    return String(r === 0 ? 0 : r);
  }

  /** Finite number clamped into [lo, hi]; anything else becomes `fallback`. */
  function clampNum(value, lo, hi, fallback) {
    if (!isFiniteNumber(value)) return fallback;
    return clamp(value, lo, hi);
  }

  /* ------------------------------------------------------------------- colour */

  /**
   * Accepts ONLY a token name in TOKENS or a #rrggbb literal.
   * Anything else (markup, quotes, css expressions, short hex, undefined) -> accent.
   */
  function resolveColor(value) {
    if (typeof value !== 'string') return FALLBACK_COLOR;
    const v = value.trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(TOKEN_VAR, v)) return TOKEN_VAR[v];
    if (HEX_RE.test(v)) return v;
    return FALLBACK_COLOR;
  }

  /** Track defaults to the neutral stroke var; an explicit value still goes through the guard. */
  function resolveTrackColor(value) {
    if (value === undefined || value === null || value === '') return DEFAULT_TRACK;
    return resolveColor(value);
  }

  /* -------------------------------------------------------------------- bands */

  /**
   * Quarter bands of the remaining budget, high to low:
   *   0: (0.75, 1.00]   1: (0.50, 0.75]   2: (0.25, 0.50]   3: [0.00, 0.25]
   * Boundaries belong to the *lower* slot: 0.75 -> 1, 0.25 -> 3, 1.0 -> 0.
   */
  function bandIndex(fraction) {
    const f = isFiniteNumber(fraction) ? clamp01(fraction) : 0;
    if (f > 0.75) return 0;
    if (f > 0.5) return 1;
    if (f > 0.25) return 2;
    return 3;
  }

  /** Slot value string for the band that owns `fraction`. */
  function slotColor(slots, fraction) {
    const idx = bandIndex(fraction);
    const value = Array.isArray(slots) ? slots[idx] : undefined;
    return typeof value === 'string' && value ? value : 'accent';
  }

  /* -------------------------------------------------------------------- timing */

  /** Remaining share of the budget, clamped to 0..1; null when there is no deadline. */
  function remainingFraction(startedAt, endsAt, nowMs) {
    if (!isFiniteNumber(endsAt)) return null;
    if (!isFiniteNumber(nowMs) || !isFiniteNumber(startedAt)) return null;
    const duration = endsAt - startedAt;
    if (duration <= 0) return nowMs >= endsAt ? 0 : 1;
    return clamp01((endsAt - nowMs) / duration);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /** 8:42 / 1:02:03; negatives, null and non-numbers clamp to 0:00. */
  function formatClock(ms) {
    if (!isFiniteNumber(ms) || ms <= 0) return '0:00';
    const total = Math.floor(ms / 1000);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total / 60) % 60;
    const seconds = total % 60;
    if (hours > 0) return hours + ':' + pad2(minutes) + ':' + pad2(seconds);
    return minutes + ':' + pad2(seconds);
  }

  /* ----------------------------------------------------------------- clarify timeout */

  /** Plugin-side ceiling for a clarify wait: 24h. Mirrors the cap the host
   *  already applied to its local `timeoutSec` setting. */
  const MAX_TIMEOUT_SEC = 86400;

  /**
   * Normalise a clarify timeout in seconds: a finite number becomes an int
   * clamped to [0, MAX_TIMEOUT_SEC], and any `<= 0` (Hermes' "unlimited")
   * becomes 0. Anything non-numeric -> null (caller decides the fallback).
   */
  function normalizeTimeoutSec(value) {
    var n = Number(value);
    if (!Number.isFinite(n)) return null;
    if (n <= 0) return 0;
    return Math.min(MAX_TIMEOUT_SEC, Math.trunc(n));
  }

  /**
   * The effective `agent.clarify_timeout` in a config bag, mirroring
   * `approval.clarify_gateway.resolve_clarify_timeout`: an explicit legacy
   * `clarify.timeout` wins, else `agent.clarify_timeout`, else the core
   * default of 90. `<= 0` is unlimited and normalises to 0. Returns null
   * when the bag cannot know the value: a non-object, or a presentation
   * projection with no `agent`/`clarify` section at all (the Desktop
   * owner's `config.get key=full` strips `agent`, so a missing section
   * there means "not read", never the 90s core default).
   */
  function clarifyTimeoutFromConfig(config) {
    if (!config || typeof config !== 'object') return null;
    var legacySection = config.clarify && typeof config.clarify === 'object' ? config.clarify : null;
    var agentSection = config.agent && typeof config.agent === 'object' ? config.agent : null;
    var legacy = legacySection ? legacySection.timeout : undefined;
    var agent = agentSection ? agentSection.clarify_timeout : undefined;
    if ((legacy === undefined || legacy === null) && (agent === undefined || agent === null)) {
      if (!agentSection && !legacySection) return null;
      return 90;
    }
    var raw = legacy !== undefined && legacy !== null ? legacy : agent;
    var n = normalizeTimeoutSec(raw);
    return n === null ? 90 : n;
  }

  /* ---------------------------------------------------------------------- svg */

  const INDETERMINATE_DASH_SHARE = 0.3;
  const INDETERMINATE_SECONDS = '1.5s';

  /**
   * ringSvg({ size, stroke, gapDeg, fraction|null, color, trackColor, animate })
   *
   * Arc starts at 12 o'clock (`rotate(-90 cx cy)`) and sweeps clockwise for
   * fraction * 360 - gapDeg degrees, so the END retreats counterclockwise as time
   * drains while the start stays pinned. A faint track circle sits behind it.
   * fraction null -> indeterminate: ~30% dash marching via a <style> keyframe,
   * emitted only when animate !== false.
   *
   * Every geometry input is clamped; every colour goes through the guard. Nothing
   * caller-supplied is ever interpolated raw.
   */
  function ringSvg(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const size = clampNum(o.size, 8, 512, 18);
    const strokeFallback = Math.max(1, Math.round(size * 0.14 * 1000) / 1000);
    const stroke = clampNum(o.stroke, 0.5, Math.max(0.5, size / 2), strokeFallback);
    const gapDeg = clampNum(o.gapDeg, 0, 180, 0);
    const animate = o.animate !== false;

    const r = Math.max(0.5, Math.round(((size - stroke) / 2) * 1000) / 1000);
    const c = size / 2;
    const circ = 2 * Math.PI * r;

    const color = resolveColor(o.color);
    const track = resolveTrackColor(o.trackColor);

    let fraction = null;
    if (o.fraction !== null && o.fraction !== undefined) {
      if (isFiniteNumber(o.fraction)) fraction = clamp01(o.fraction);
    }

    const cx = num(c);
    const rr = num(r);
    const sw = num(stroke);

    const out = [];
    out.push(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + num(size) + ' ' + num(size) +
        '" width="' + num(size) + '" height="' + num(size) + '" aria-hidden="true" focusable="false">'
    );

    // Track: the depleted remainder, faint, always behind the arc.
    out.push(
      '<circle cx="' + cx + '" cy="' + cx + '" r="' + rr + '" fill="none" stroke="' + track +
        '" stroke-width="' + sw + '" stroke-linecap="round" opacity="0.35"/>'
    );

    if (fraction === null) {
      const dash = circ * INDETERMINATE_DASH_SHARE;
      // The march is driven by `phase` (0..1 of one revolution) so it repaints like
      // everything else. CSS keyframes were used first and did not animate in the
      // Desktop renderer: the animation object existed with correct keyframes and the
      // offset never moved. A caller that passes no phase still gets the stylesheet.
      const hasPhase = o.phase !== undefined && o.phase !== null && isFiniteNumber(o.phase);
      const phase = hasPhase ? ((o.phase % 1) + 1) % 1 : 0;
      if (animate && !hasPhase) {
        out.push(
          '<style>@keyframes wt-ring-march{from{stroke-dashoffset:0}to{stroke-dashoffset:' +
            num(-circ) + '}}.wt-ring-march{animation:wt-ring-march ' + INDETERMINATE_SECONDS +
            ' linear infinite}</style>'
        );
      }
      out.push(
        '<circle class="wt-ring-march" cx="' + cx + '" cy="' + cx + '" r="' + rr +
          '" fill="none" stroke="' + color + '" stroke-width="' + sw +
          '" stroke-linecap="round" transform="rotate(-90 ' + cx + ' ' + cx + ')"' +
          ' stroke-dasharray="' + num(dash) + ' ' + num(circ - dash) + '"' +
          ' stroke-dashoffset="' + num(-circ * phase) + '"/>'
      );
    } else {
      const sweep = clamp(fraction * 360 - gapDeg, 0, 360);
      const arc = (circ * sweep) / 360;
      if (arc > 0.01) {
        // Dash begins at the circle's path start; rotate(-90) puts that at 12 o'clock,
        // and circle paths run clockwise, so the arc grows clockwise from the top.
        out.push(
          '<circle cx="' + cx + '" cy="' + cx + '" r="' + rr + '" fill="none" stroke="' + color +
            '" stroke-width="' + sw + '" stroke-linecap="round" transform="rotate(-90 ' + cx + ' ' + cx +
            ')" stroke-dasharray="' + num(arc) + ' ' + num(Math.max(0, circ - arc)) +
            '" stroke-dashoffset="0"/>'
        );
      }
    }

    out.push('</svg>');
    return out.join('');
  }

  /* -------------------------------------------------------------- animations */

  /** Working animation identifiers (indeterminate, for busy/thinking state). */
  const WORKING_ANIMS = {
    'marching-ring': { label: 'Marching Ring' },
    'spinner': { label: 'Spinner' },
    'orbit': { label: 'Orbit' },
    'pulse-ring': { label: 'Pulse Ring' },
    'bounce-dots': { label: 'Bounce Dots' }
  };

  const DEFAULT_WORKING_ANIM = 'marching-ring';

  /** Waiting animation identifiers (determinate, for countdown ring track). */
  const WAITING_ANIMS = {
    'fade-ring': { label: 'Fade Ring' },
    'pulse-track': { label: 'Pulse Track' },
    'orbit-track': { label: 'Orbit Track' }
  };

  const DEFAULT_WAITING_ANIM = 'fade-ring';

  /**
   * workingSvg({ size, stroke, anim, color, trackColor, phase })
   * Returns SVG markup for the selected working (indeterminate) animation.
   * `phase` is a 0..1 value for the current position within one animation cycle,
   * so the animation can be driven by the host clock instead of CSS keyframes
   * (used when the caller passes a phase — no <style> emitted in that case).
   * Every geometry input is clamped; every colour goes through the guard.
   */
  function workingSvg(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const anim = typeof o.anim === 'string' && WORKING_ANIMS[o.anim] ? o.anim : DEFAULT_WORKING_ANIM;
    const size = clampNum(o.size, 8, 512, 18);
    const strokeFallback = Math.max(1, Math.round(size * 0.14 * 1000) / 1000);
    const stroke = clampNum(o.stroke, 0.5, size / 2, strokeFallback);
    const color = resolveColor(o.color);
    const track = resolveTrackColor(o.trackColor);
    const hasPhase = o.phase !== undefined && o.phase !== null && isFiniteNumber(o.phase);
    const phase = hasPhase ? ((o.phase % 1) + 1) % 1 : 0;
    const animate = o.animate !== false;
    const r = Math.max(0.5, Math.round(((size - stroke) / 2) * 1000) / 1000);
    const c = size / 2;
    const circ = 2 * Math.PI * r;
    const cx = num(c);
    const rr = num(r);
    const sw = num(stroke);
    const out = [];

    out.push(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + num(size) + ' ' + num(size) +
        '" width="' + num(size) + '" height="' + num(size) + '" aria-hidden="true" focusable="false">'
    );

    if (anim === 'marching-ring') {
      const dash = circ * INDETERMINATE_DASH_SHARE;
      if (animate && !hasPhase) {
        out.push(
          '<style>.wt-march{animation:wt-march ' + INDETERMINATE_SECONDS +
            ' linear infinite}</style>'
        );
      }
      out.push(
        '<circle cx="' + cx + '" cy="' + cx + '" r="' + rr + '" fill="none" stroke="' + track +
          '" stroke-width="' + sw + '" stroke-linecap="round" opacity="0.35"/>',
        '<circle class="' + (!hasPhase ? 'wt-march' : '') + '" cx="' + cx + '" cy="' + cx + '" r="' + rr +
          '" fill="none" stroke="' + color + '" stroke-width="' + sw +
          '" stroke-linecap="round" transform="rotate(-90 ' + cx + ' ' + cx + ')"' +
          ' stroke-dasharray="' + num(dash) + ' ' + num(circ - dash) + '"' +
          ' stroke-dashoffset="' + num(-circ * phase) + '"/>'
      );
    } else if (anim === 'spinner') {
      // Track: faint full circle
      out.push(
        '<circle cx="' + cx + '" cy="' + cx + '" r="' + rr + '" fill="none" stroke="' + track +
          '" stroke-width="' + sw + '" stroke-linecap="round" opacity="0.25"/>'
      );
      // Arc: 75% of the circumference sweeping so it looks like a spinning arc
      const arcDash = circ * 0.75;
      if (animate && !hasPhase) {
        out.push(
          '<style>.wt-spin{animation:wt-spin 1.2s steps(29) infinite}</style>'
        );
      }
      out.push(
        '<circle class="' + (!hasPhase ? 'wt-spin' : '') + '" cx="' + cx + '" cy="' + cx + '" r="' + rr +
          '" fill="none" stroke="' + color + '" stroke-width="' + sw +
          '" stroke-linecap="round" transform="rotate(-90 ' + cx + ' ' + cx + ')"' +
          ' stroke-dasharray="' + num(arcDash) + ' ' + num(circ - arcDash) + '"' +
          ' stroke-dashoffset="' + num(-circ * phase) + '"/>'
      );
    } else if (anim === 'orbit') {
      // Dotted ring: many small dashes orbiting
      const dotCount = 12;
      const dotLen = circ * 0.08;
      const gapLen = (circ - dotLen * dotCount) / dotCount;
      if (animate && !hasPhase) {
        out.push(
          '<style>.wt-orbit{animation:wt-orbit 2.2s steps(53) infinite}</style>'
        );
      }
      out.push(
        '<circle class="' + (!hasPhase ? 'wt-orbit' : '') + '" cx="' + cx + '" cy="' + cx + '" r="' + rr +
          '" fill="none" stroke="' + color + '" stroke-width="' + sw +
          '" stroke-linecap="round" transform="rotate(-90 ' + cx + ' ' + cx + ')"' +
          ' stroke-dasharray="' + num(dotLen) + ' ' + num(gapLen) + '"' +
          ' stroke-dashoffset="' + num(-circ * phase) + '"/>'
      );
    } else if (anim === 'pulse-ring') {
      // Full ring that pulses opacity
      if (animate && !hasPhase) {
        out.push(
          '<style>@keyframes wt-pulse{0%,100%{opacity:0.25}50%{opacity:1}}.wt-pulse{animation:wt-pulse 1.5s ease-in-out infinite}</style>'
        );
      }
      const pulsePhase = hasPhase ? 0.25 + 0.75 * (1 - Math.cos(phase * 2 * Math.PI)) / 2 : 0.25;
      out.push(
        '<circle cx="' + cx + '" cy="' + cx + '" r="' + rr + '" fill="none" stroke="' + color +
          '" stroke-width="' + sw + '" stroke-linecap="round"' +
          ' opacity="' + num(pulsePhase) + '" class="' + (!hasPhase ? 'wt-pulse' : '') + '"/>'
      );
    } else if (anim === 'bounce-dots') {
      // Three dots bouncing vertically
      const dotR = Math.max(1, Math.round(stroke * 0.7 * 1000) / 1000);
      const spacing = size / 4;
      const midY = size / 2;
      const dotC = resolveColor(o.color);
      if (animate && !hasPhase) {
        out.push(
          '<style>' +
            '@keyframes wt-bounce1{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}' +
            '@keyframes wt-bounce2{0%,100%{transform:translateY(-3px)}50%{transform:translateY(0)}}' +
            '@keyframes wt-bounce3{0%,100%{transform:translateY(-1.5px)}50%{transform:translateY(-4.5px)}}' +
            '.wt-b1{animation:wt-bounce1 0.6s ease-in-out infinite}' +
            '.wt-b2{animation:wt-bounce2 0.6s ease-in-out infinite 0.15s}' +
            '.wt-b3{animation:wt-bounce3 0.6s ease-in-out infinite 0.3s}' +
            '</style>'
        );
      }
      [0, 1, 2].forEach(function (i) {
        var delay = hasPhase ? (-circ * i / 3) : 0;
        var cls = !hasPhase ? ['wt-b1', 'wt-b2', 'wt-b3'][i] : '';
        out.push(
          '<circle class="' + cls + '" cx="' + num(size / 2 - spacing + i * spacing) +
            '" cy="' + num(midY) + '" r="' + num(dotR) + '" fill="' + dotC + '"' +
            (hasPhase ? ' opacity="' + num(0.3 + 0.7 * (Math.sin(phase * 2 * Math.PI + i * 2.094) * 0.5 + 0.5)) + '"' : '') +
            ' stroke="none"/>'
        );
      });
    }

    out.push('</svg>');
    return out.join('');
  }

  /**
   * waitingSvg({ size, stroke, fraction, anim, color, trackColor, animate, nowMs })
   * Returns SVG markup for the waiting (determinate countdown ring) with the
   * selected track animation. When anim is not 'fade-ring', the track circle
   * gets an extra animation (pulse opacity, or slow orbit).
   * `nowMs` (optional) drives that track animation from the clock so repeated
   * repaints advance it instead of restarting a CSS keyframe; without it the
   * SVG carries the stylesheet form and static geometry.
   * fraction 0..1 sweeping clockwise from 12 o'clock; fraction null = full.
   */
  function waitingSvg(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const anim = typeof o.anim === 'string' && WAITING_ANIMS[o.anim] ? o.anim : DEFAULT_WAITING_ANIM;
    const size = clampNum(o.size, 8, 512, 18);
    const strokeFallback = Math.max(1, Math.round(size * 0.14 * 1000) / 1000);
    const stroke = clampNum(o.stroke, 0.5, size / 2, strokeFallback);
    const color = resolveColor(o.color);
    const track = resolveTrackColor(o.trackColor);
    const gapDeg = clampNum(o.gapDeg, 0, 180, 0);
    const animate = o.animate !== false;
    const hasPhase = o.nowMs !== undefined && o.nowMs !== null && isFiniteNumber(o.nowMs);
    const nowMs = hasPhase ? o.nowMs : 0;
    const r = Math.max(0.5, Math.round(((size - stroke) / 2) * 1000) / 1000);
    const c = size / 2;
    const circ = 2 * Math.PI * r;
    const cx = num(c);
    const rr = num(r);
    const sw = num(stroke);
    const out = [];

    let fraction = null;
    if (o.fraction !== null && o.fraction !== undefined) {
      if (isFiniteNumber(o.fraction)) fraction = clamp01(o.fraction);
    }
    if (fraction === null) fraction = 1;

    out.push(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + num(size) + ' ' + num(size) +
        '" width="' + num(size) + '" height="' + num(size) + '" aria-hidden="true" focusable="false">'
    );

    // Track circle — may carry an animation
    if (anim === 'pulse-track') {
      if (animate && !hasPhase) {
        out.push(
          '<style>.wt-ptrack{animation:wt-pulse 2s ease-in-out infinite}</style>'
        );
      }
      const pulsePhase = hasPhase
        ? 0.25 + 0.75 * (1 - Math.cos(((nowMs % 2000) / 2000) * 2 * Math.PI)) / 2
        : 0.25;
      out.push(
        '<circle' + (hasPhase ? '' : ' class="wt-ptrack"') + ' cx="' + cx + '" cy="' + cx + '" r="' + rr +
          '" fill="none" stroke="' + track + '" stroke-width="' + sw + '" stroke-linecap="round"' +
          (hasPhase ? ' opacity="' + num(pulsePhase) + '"' : '') + '/>'
      );
    } else if (anim === 'orbit-track') {
      // Dotted track that slowly orbits behind the solid arc
      const dotCount = 8;
      const dotLen = circ * 0.04;
      const gapLen = (circ - dotLen * dotCount) / dotCount;
      const orbitPhase = hasPhase ? ((nowMs % 4000) / 4000) : 0;
      if (animate && !hasPhase) {
        out.push(
          '<style>.wt-otrack{animation:wt-orbit 4s linear infinite}</style>'
        );
      }
      out.push(
        '<circle' + (hasPhase ? '' : ' class="wt-otrack"') + ' cx="' + cx + '" cy="' + cx + '" r="' + rr +
          '" fill="none" stroke="' + track + '" stroke-width="' + sw + '" stroke-linecap="round"' +
          ' stroke-dasharray="' + num(dotLen) + ' ' + num(gapLen) + '"' +
          ' stroke-dashoffset="' + num(-circ * orbitPhase) + '" opacity="0.35"/>'
      );
    } else {
      // Fade-ring (default): standard faint track
      out.push(
        '<circle cx="' + cx + '" cy="' + cx + '" r="' + rr + '" fill="none" stroke="' + track +
          '" stroke-width="' + sw + '" stroke-linecap="round" opacity="0.35"/>'
      );
    }

    // Depletion arc
    if (fraction == null || fraction > 0) {
      const sweep = clamp(fraction * 360 - gapDeg, 0, 360);
      const arc = (circ * sweep) / 360;
      if (arc > 0.01) {
        out.push(
          '<circle cx="' + cx + '" cy="' + cx + '" r="' + rr + '" fill="none" stroke="' + color +
            '" stroke-width="' + sw + '" stroke-linecap="round" transform="rotate(-90 ' + cx + ' ' + cx +
            ')" stroke-dasharray="' + num(arc) + ' ' + num(Math.max(0, circ - arc)) +
            '" stroke-dashoffset="0"/>'
        );
      }
    }

    out.push('</svg>');
    return out.join('');
  }

  /* ----------------------------------------------------------------- chip text */

  // Titles in kind order. `gate` is a wait with a deadline taken from the poll,
  // `busy` is a live turn: the state an approval never leaves, so it is the only
  // thing a plugin can paint for one.
  const TITLES = {
    clarify: 'Waiting on you',
    approval: 'Approval needed',
    generic: 'Waiting on you',
    gate: 'Waiting on you',
    busy: 'Working'
  };

  /** { title, detail, time, fraction|null, tone } — all display decisions for the chip. */
  function chipText(wait, nowMs) {
    const w = wait && typeof wait === 'object' ? wait : {};
    const kind = typeof w.kind === 'string' ? w.kind : '';
    const startedAt = isFiniteNumber(w.startedAt) ? w.startedAt : null;
    const endsAt = isFiniteNumber(w.endsAt) ? w.endsAt : null;
    const now = isFiniteNumber(nowMs) ? nowMs : startedAt === null ? 0 : startedAt;

    const fraction = endsAt !== null
      ? remainingFraction(startedAt === null ? endsAt : startedAt, endsAt, now)
      : null;

    let time;
    if (endsAt !== null) {
      time = formatClock(Math.max(0, endsAt - now));
    } else {
      time = 'waiting ' + formatClock(startedAt === null ? 0 : Math.max(0, now - startedAt));
    }

    let tone = 'ok';
    if (fraction !== null) {
      if (fraction <= 0.25) tone = 'danger';
      else if (fraction <= 0.5) tone = 'warn';
    }

    return {
      title: TITLES[kind] || TITLES.clarify,
      detail: typeof w.reason === 'string' ? w.reason : '',
      time: time,
      fraction: fraction,
      tone: tone
    };
  }

  return {
    TOKENS,
    PRESETS,
    DEFAULT_PRESET,
    MAX_TIMEOUT_SEC,
    bandIndex,
    slotColor,
    remainingFraction,
    formatClock,
    normalizeTimeoutSec,
    clarifyTimeoutFromConfig,
    ringSvg,
    chipText,
    resolveColor,
    WORKING_ANIMS,
    WAITING_ANIMS,
    DEFAULT_WORKING_ANIM,
    DEFAULT_WAITING_ANIM,
    workingSvg,
    waitingSvg
  };
})();

export default WT_CORE;
