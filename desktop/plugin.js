// hermes-timeout-meter — generated bundle. Do not edit; edit src/ and run build.mjs.
import { atom, useValue, computed, PALETTE_AREA, COMPOSER_AREAS, host } from '@hermes/plugin-sdk';
import { useRef, useEffect } from 'react';
import { jsx } from 'react/jsx-runtime';

// ---- src/core.js ----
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

// ---- src/ui.js ----
/*
 * Hermes Timeout Meter — UI layer (WT_UI).
 *
 * Runs inside the Hermes desktop renderer. This file is NOT compiled: no JSX
 * syntax, no local imports, no `react` import. Everything arrives through
 * `deps` (`jsx`, `useRef`/`useEffect`/`useState`/`useMemo`, `CORE`).
 * SettingsPage and ChatChip are pure functions; only SendRing touches hooks.
 *
 * Build contract: colours come only from theme CSS vars (or a user hex that has
 * already been through CORE.resolveColor). No literal rgb()/hex styling, and we
 * never set a page background.
 *
 * Every component is callable as a plain function (tests stub the hooks).
 */
const WT_UI = (function () {
  'use strict';

  /** Band labels, index === slot index === CORE.bandIndex(fraction). */
  var MARCH_MS = 1500;
  var BAND_LABELS = ['100-75%', '75-50%', '50-25%', '25-0%'];

  /** Fallback swatch for `<input type="color">` when a slot holds a token. This is a
   *  control VALUE (the native picker requires a #rrggbb), never a style. */
  var PLACEHOLDER_HEX = '#808080';

  var HEX_RE = /^#[0-9a-f]{6}$/i;
  var PRESET_ORDER = ['solid', 'two', 'three', 'four'];
  var MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  var DEFAULT_TOKENS = ['accent', 'green', 'yellow', 'red'];

  function str(v) {
    return v === null || v === undefined ? '' : String(v);
  }

  function isNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function clamp01(v) {
    if (!isNum(v)) return 0;
    if (v < 0) return 0;
    if (v > 1) return 1;
    return v;
  }

  function vanillaJsx(type, props) {
    return { type: type, props: props || {} };
  }

  function create(deps) {
    var d = deps || {};

    var jsx = typeof d.jsx === 'function' ? d.jsx : vanillaJsx;
    var useRef = typeof d.useRef === 'function' ? d.useRef : function (v) { return { current: v === undefined ? null : v }; };
    var useEffect = typeof d.useEffect === 'function' ? d.useEffect : function () {};
    var CORE = d.CORE || {};

    /* ---------------------------------------------------------------- core shims */

    function tokens() {
      var t = CORE.TOKENS;
      return Array.isArray(t) && t.length ? t : DEFAULT_TOKENS;
    }

    function presets() {
      var p = CORE.PRESETS;
      return p && typeof p === 'object' ? p : {};
    }

    function presetNames() {
      var p = presets();
      var known = PRESET_ORDER.filter(function (n) { return !!p[n]; });
      var extra = Object.keys(p).filter(function (n) { return PRESET_ORDER.indexOf(n) === -1; });
      var all = known.concat(extra);
      return all.length ? all : PRESET_ORDER.slice();
    }

    /**
     * Resolve a slot value to a safe CSS colour. CORE.resolveColor is the single
     * authority (it only allows tokens + /^#[0-9a-f]{6}$/); the local fallback
     * mirrors it so the UI degrades safely if CORE is partial.
     */
    function resolve(value) {
      if (typeof CORE.resolveColor === 'function') {
        try {
          var out = CORE.resolveColor(value);
          if (typeof out === 'string' && out) return out;
        } catch (e) { /* fall through */ }
      }
      var v = str(value);
      if (tokens().indexOf(v) !== -1) return 'var(--ui-' + v + ')';
      if (HEX_RE.test(v)) return v;
      return 'var(--ui-accent)';
    }

    /**
     * Allowlisted slot values (token name or #rrggbb) for handing to a child
     * component: raw settings strings never ride along in element props.
     */
    function safeSlotValues(values) {
      var list = Array.isArray(values) ? values : [];
      return [0, 1, 2, 3].map(function (i) {
        var v = str(list[i]);
        if (tokens().indexOf(v) !== -1) return v;
        if (HEX_RE.test(v)) return v.toLowerCase();
        return 'accent';
      });
    }

    /** Known animation identifier from `options`, else `fallback`, else the first option. */
    function animName(options, value, fallback) {
      var v = str(value);
      if (options && typeof options === 'object') {
        if (Object.prototype.hasOwnProperty.call(options, v)) return v;
        var fb = str(fallback);
        if (Object.prototype.hasOwnProperty.call(options, fb)) return fb;
        var keys = Object.keys(options);
        if (keys.length) return keys[0];
      }
      return str(fallback);
    }

    /** Four slot values for a settings bag (falls back to the preset, then to tokens). */
    function slotsOf(source, slotsKey, presetKey) {
      var s = source || {};
      var sk = slotsKey || 'slots';
      var pk = presetKey || 'preset';
      var raw = Array.isArray(s[sk]) ? s[sk] : null;
      if (!raw) {
        var p = presets()[s[pk]] || presets()[CORE.DEFAULT_PRESET] || presets().four;
        raw = p && Array.isArray(p.slots) ? p.slots : tokens();
      }
      var fallback = tokens();
      return [0, 1, 2, 3].map(function (i) {
        var v = str(raw[i]);
        return v || str(fallback[i % fallback.length]) || 'accent';
      });
    }

    function bandOf(fraction) {
      var f = clamp01(fraction);
      if (typeof CORE.bandIndex === 'function') {
        try {
          var i = CORE.bandIndex(f);
          if (isNum(i)) return Math.min(3, Math.max(0, Math.round(i)));
        } catch (e) { /* fall through */ }
      }
      return Math.min(3, Math.floor((1 - f) * 4));
    }

    /**
     * RAW slot value (token name or #rrggbb) for the band covering `fraction`.
     * This — not a resolved `var(--ui-*)` — is what goes into ringSvg, because
     * ringSvg applies resolveColor itself and only accepts tokens/hex. Passing an
     * already-resolved var() would be rejected and fall back to accent.
     */
    function rawColorFor(slots, fraction) {
      var f = fraction === null || fraction === undefined ? 1 : clamp01(fraction);
      var raw = null;
      if (typeof CORE.slotColor === 'function') {
        try { raw = CORE.slotColor(slots, f); } catch (e) { raw = null; }
      }
      if (raw === null || raw === undefined) raw = slots[bandOf(f)];
      raw = str(raw);
      return raw || 'accent';
    }

    /** Resolved CSS colour (var(--ui-*)) for the band covering `fraction`. */
    function colorCssFor(slots, fraction) {
      return resolve(rawColorFor(slots, fraction));
    }

    /**
     * Raw colour to hand to ringSvg for a live model. The host already resolves
     * the band slot into `model.color` (a token name or hex); fall back to
     * computing it from settings only when the host did not supply one.
     */
    function modelColor(model, fraction) {
      var raw = str(model && model.color);
      if (raw) return raw;
      var src = model && model.settings ? model.settings : model;
      return rawColorFor(slotsOf(src), fraction);
    }

    /**
     * Raw colour for the send ring. Host models carry `sendColor`, computed from
     * the separate `sendSlots`; older models / unit tests fall back to the
     * waiting-ring colour source.
     */
    function sendColorFor(model, fraction) {
      var raw = str(model && model.sendColor);
      if (raw) return raw;
      var src = model && model.sendSettings ? model.sendSettings : null;
      if (src && Array.isArray(src.sendSlots)) return rawColorFor(src.sendSlots, fraction);
      return modelColor(model, fraction);
    }

    /**
     * Defence in depth for markup that goes through dangerouslySetInnerHTML:
     * CORE.ringSvg already validates colour/geometry, and we refuse anything that
     * looks like script or an inline event handler.
     */
    function safeSvg(markup) {
      if (typeof markup !== 'string' || !markup) return '';
      if (/<\s*script/i.test(markup)) return '';
      if (/\son[a-z]+\s*=/i.test(markup)) return '';
      if (/javascript:/i.test(markup)) return '';
      return markup;
    }

    function ringMarkup(size, stroke, fraction, color, animate, anim, isWaiting) {
      if (typeof CORE.ringSvg !== 'function') return '';
      try {
        var indeterminate = fraction === null || fraction === undefined;
        // When an animation is specified, dispatch to the matching SVG generator.
        if (indeterminate && typeof anim === 'string' && anim !== 'marching-ring' && typeof CORE.workingSvg === 'function') {
          var out = CORE.workingSvg({
            size: size,
            stroke: stroke,
            anim: anim,
            color: color,
            phase: (Date.now() % MARCH_MS) / MARCH_MS
          });
          return safeSvg(out);
        }
        if (!indeterminate && isWaiting && typeof anim === 'string' && anim !== 'fade-ring' && typeof CORE.waitingSvg === 'function') {
          var out = CORE.waitingSvg({
            size: size,
            stroke: stroke,
            fraction: clamp01(fraction),
            anim: anim,
            color: color,
            animate: animate !== false,
            // Phase-drive the track animation (pulse / orbit) from the clock so
            // the 100ms repaint advances it instead of restarting a keyframe.
            nowMs: animate !== false ? Date.now() : null
          });
          return safeSvg(out);
        }
        var out = CORE.ringSvg({
          size: size,
          stroke: stroke,
          fraction: indeterminate ? null : clamp01(fraction),
          color: color,
          animate: indeterminate ? false : animate !== false,
          phase: indeterminate ? (Date.now() % MARCH_MS) / MARCH_MS : undefined
        });
        return safeSvg(out);
      } catch (e) {
        return '';
      }
    }

    /* --------------------------------------------------------------- style atoms */

    function switchTrack(on) {
      return {
        position: 'relative',
        width: '34px',
        height: '20px',
        flex: '0 0 auto',
        padding: 0,
        borderRadius: '999px',
        border: '1px solid var(--ui-stroke-secondary)',
        background: on ? 'var(--ui-accent)' : 'var(--ui-bg-elevated)',
        cursor: 'pointer',
        transition: 'background 120ms linear'
      };
    }

    function switchKnob(on) {
      return {
        position: 'absolute',
        top: '2px',
        left: on ? '16px' : '2px',
        width: '14px',
        height: '14px',
        borderRadius: '999px',
        background: on ? 'var(--ui-bg-elevated)' : 'var(--ui-text-tertiary)',
        transition: 'left 120ms ease'
      };
    }

    function buttonStyle(active) {
      return {
        appearance: 'none',
        font: 'inherit',
        fontSize: '12px',
        padding: '5px 10px',
        borderRadius: '7px',
        border: '1px solid ' + (active ? 'var(--ui-accent)' : 'var(--ui-stroke-secondary)'),
        background: active ? 'var(--ui-bg-elevated)' : 'transparent',
        color: active ? 'var(--ui-text-primary)' : 'var(--ui-text-secondary)',
        cursor: 'pointer',
        whiteSpace: 'nowrap'
      };
    }

    /* ------------------------------------------------------------------ Settings */

    function SettingsPage(props) {
      var settings = (props && props.settings) || {};
      var setSettings = props && props.setSettings;
      var slots = slotsOf(settings);
      var safeSlots = safeSlotValues(slots);
      var sendSlots = slotsOf(settings, 'sendSlots', 'sendPreset');
      var safeSendSlots = safeSlotValues(sendSlots);
      var sendEnabled = settings.sendRing !== false;
      var names = presetNames();
      var currentPreset = str(settings.preset) || str(CORE.DEFAULT_PRESET) || 'four';
      var currentSendPreset = str(settings.sendPreset) || str(CORE.DEFAULT_PRESET) || 'four';
      var clarifyKnown = !!(props && props.clarifyTimeout != null);
      var clarifyValue = clarifyKnown
        ? props.clarifyTimeout
        : settings && settings.timeoutSec != null ? settings.timeoutSec : 600;
      var clarifyStatus = props && props.clarifyStatus ? props.clarifyStatus : null;

      function commit(next) {
        if (typeof setSettings === 'function') setSettings(next);
      }

      function patch(extra) {
        var next = {};
        var k;
        for (k in settings) {
          if (Object.prototype.hasOwnProperty.call(settings, k)) next[k] = settings[k];
        }
        for (k in extra) {
          if (Object.prototype.hasOwnProperty.call(extra, k)) next[k] = extra[k];
        }
        commit(next);
      }

      function applyPresetTo(name, presetField, slotsField) {
        var p = presets()[name];
        var raw = p && Array.isArray(p.slots) ? p.slots : tokens();
        var nextSlots = [0, 1, 2, 3].map(function (i) {
          var v = str(raw[i]);
          return v || str(tokens()[i % tokens().length]) || 'accent';
        });
        var extra = {};
        extra[presetField] = name;
        extra[slotsField] = nextSlots;
        patch(extra);
      }

      function applyPreset(name) {
        applyPresetTo(name, 'preset', 'slots');
      }

      function applySendPreset(name) {
        applyPresetTo(name, 'sendPreset', 'sendSlots');
      }

      function setSlotField(index, value, slotsField, sourceSlots) {
        var nextSlots = sourceSlots.slice();
        nextSlots[index] = str(value) || 'accent';
        var extra = {};
        extra[slotsField] = nextSlots;
        patch(extra);
      }

      function setSlot(index, value) {
        setSlotField(index, value, 'slots', slots);
      }

      function setSendSlot(index, value) {
        setSlotField(index, value, 'sendSlots', sendSlots);
      }

      /* ---- switches ---- */
      function switchRow(id, label, hint) {
        var on = settings[id] !== false;
        return jsx('div', {
          key: id,
          'data-wt-row': id,
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            minWidth: 0
          },
          children: [
            jsx('div', {
              key: 'label',
              style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 },
              children: [
                jsx('span', {
                  key: 't',
                  style: { fontSize: '13px', color: 'var(--ui-text-primary)' },
                  children: label
                }),
                hint
                  ? jsx('span', {
                    key: 'h',
                    style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                    children: hint
                  })
                  : null
              ]
            }),
            jsx('button', {
              key: 'switch',
              type: 'button',
              role: 'switch',
              'aria-checked': !!on,
              'aria-label': label,
              'data-wt-switch': id,
              onClick: function () {
                var p = {};
                p[id] = !on;
                patch(p);
              },
              style: switchTrack(on),
              children: jsx('span', { key: 'knob', style: switchKnob(on) })
            })
          ]
        });
      }

      /* ---- preset row ---- */
      function presetButtonsFor(activePreset, dataAttr, pick) {
        return names.map(function (name) {
          var p = presets()[name] || {};
          var label = str(p.label) || (name.charAt(0).toUpperCase() + name.slice(1));
          var active = name === activePreset;
          var props = {
            key: 'preset-' + name,
            type: 'button',
            'aria-pressed': !!active,
            onClick: function () { pick(name); },
            style: buttonStyle(active),
            children: label
          };
          props[dataAttr] = name;
          return jsx('button', props);
        });
      }
      var presetButtons = presetButtonsFor(currentPreset, 'data-wt-preset', applyPreset);
      var sendPresetButtons = presetButtonsFor(currentSendPreset, 'data-wt-send-preset', applySendPreset);

      /* ---- four colour slots, used by the waiting ring and the send ring ---- */
      function buildSlotRows(sourceSlots, onChange, opts) {
        var o = opts || {};
        var slotAttr = o.slotAttr || 'data-wt-slot';
        var tokenAttr = o.tokenAttr || 'data-wt-token';
        var hexAttr = o.hexAttr || 'data-wt-hex';
        var ariaPrefix = o.ariaPrefix || 'Slot ';
        return [0, 1, 2, 3].map(function (i) {
          var value = sourceSlots[i];
          var isHex = HEX_RE.test(value);
          var isToken = tokens().indexOf(value) !== -1;
          // Unknown/custom values are never echoed back into props — only a known
          // token or a validated hex renders. The select shows "custom" instead.
          var isCustom = !isHex && !isToken;
          var options = tokens().map(function (t) {
            return jsx('option', { key: 'o-' + t, value: t, children: t });
          });
          if (isHex || isCustom) {
            options = [jsx('option', { key: 'o-custom', value: '', children: 'custom' })].concat(options);
          }
          var selectProps = {
            key: 'select',
            'aria-label': ariaPrefix + (i + 1) + ' token (' + BAND_LABELS[i] + ')',
            value: isToken ? value : '',
            onChange: function (ev) {
              var next = ev && ev.target ? ev.target.value : '';
              onChange(i, next || PLACEHOLDER_HEX);
            },
            style: {
              flex: '1 1 auto',
              minWidth: 0,
              font: 'inherit',
              fontSize: '12px',
              padding: '3px 4px',
              borderRadius: '6px',
              border: '1px solid var(--ui-stroke-secondary)',
              background: 'var(--ui-bg-elevated)',
              color: 'var(--ui-text-primary)'
            },
            children: options
          };
          selectProps[tokenAttr] = i;
          var inputProps = {
            key: 'hex',
            type: 'color',
            'aria-label': ariaPrefix + (i + 1) + ' custom hex (' + BAND_LABELS[i] + ')',
            value: isHex ? value.toLowerCase() : PLACEHOLDER_HEX,
            onChange: function (ev) {
              var next = ev && ev.target ? ev.target.value : '';
              onChange(i, HEX_RE.test(str(next)) ? str(next).toLowerCase() : PLACEHOLDER_HEX);
            },
            style: {
              flex: '0 0 auto',
              width: '26px',
              height: '22px',
              padding: 0,
              border: '1px solid var(--ui-stroke-secondary)',
              borderRadius: '6px',
              background: 'transparent',
              cursor: 'pointer'
            }
          };
          inputProps[hexAttr] = i;
          var rowProps = {
            key: 'slot-' + i,
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              minWidth: 0
            },
            children: [
              jsx('span', {
                key: 'band',
                style: {
                  flex: '0 0 66px',
                  width: '66px',
                  fontFamily: MONO,
                  fontSize: '11px',
                  color: 'var(--ui-text-secondary)'
                },
                children: BAND_LABELS[i]
              }),
              jsx('span', {
                key: 'swatch',
                'aria-hidden': true,
                style: {
                  flex: '0 0 auto',
                  width: '12px',
                  height: '12px',
                  borderRadius: '999px',
                  border: '1px solid var(--ui-stroke-secondary)',
                  background: resolve(value)
                }
              }),
              jsx('select', selectProps),
              jsx('input', inputProps)
            ]
          };
          rowProps[slotAttr] = i;
          return jsx('div', rowProps);
        });
      }
      var slotRows = buildSlotRows(slots, setSlot, {});
      var sendSlotRows = buildSlotRows(sendSlots, setSendSlot, {
        slotAttr: 'data-wt-send-slot',
        tokenAttr: 'data-wt-send-token',
        hexAttr: 'data-wt-send-hex',
        ariaPrefix: 'Send ring slot '
      });

      /* ---- live preview (animated component, above) ---- */

      // The host wires its fake-wait trigger as a `preview` prop; the contract's
      // settings.onTest is honoured too so either wiring works.
      function runTest() {
        var sources = [
          props && props.preview,
          props && props.onTest,
          settings && settings.onTest
        ];
        for (var k = 0; k < sources.length; k += 1) {
          if (typeof sources[k] === 'function') { sources[k](15); return; }
        }
      }

      /* ---- animation section (built outside return so var/function is valid) ---- */
      var animSection = null;
      var coreAnims = typeof CORE !== 'undefined' ? CORE : {};
      var workingOpts = coreAnims.WORKING_ANIMS;
      var waitingOpts = coreAnims.WAITING_ANIMS;
      var defaultWorking = coreAnims.DEFAULT_WORKING_ANIM || 'marching-ring';
      var defaultWaiting = coreAnims.DEFAULT_WAITING_ANIM || 'fade-ring';
      var hasAnims = workingOpts && typeof workingOpts === 'object' && Object.keys(workingOpts).length > 0;
      if (hasAnims) {
        function animSelect(key, label, options, currentVal, fallback, kind) {
          var cur = animName(options, currentVal, fallback);
          var optEls = Object.keys(options).map(function (k) {
            var lbl = (options[k] && options[k].label) || k;
            return jsx('option', { key: k, value: k, children: lbl });
          });
          return jsx('div', {
            key: key,
            'data-wt-anim-selector': key,
            style: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 },
            children: [
              jsx('span', {
                key: 'l',
                style: { fontSize: '12px', color: 'var(--ui-text-secondary)', whiteSpace: 'nowrap' },
                children: label
              }),
              jsx('select', {
                key: 's',
                value: cur,
                'aria-label': label,
                'data-wt-anim': key,
                onChange: function (ev) {
                  var nv = ev && ev.target ? ev.target.value : cur;
                  var p = {};
                  p[key] = animName(options, nv, cur);
                  patch(p);
                },
                style: {
                  flex: '1 1 auto',
                  minWidth: 0,
                  font: 'inherit',
                  fontSize: '12px',
                  padding: '3px 4px',
                  borderRadius: '6px',
                  border: '1px solid var(--ui-stroke-secondary)',
                  background: 'var(--ui-bg-elevated)',
                  color: 'var(--ui-text-primary)'
                },
                children: optEls
              }),
              jsx(AnimPreview, {
                key: 'preview',
                kind: kind,
                anim: cur,
                slots: safeSlots
              })
            ]
          });
        }
        animSection = jsx('div', {
          key: 'anims',
          style: { display: 'flex', flexDirection: 'column', gap: '8px' },
          children: [
            jsx('span', {
              key: 'h',
              style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
              children: 'Animations'
            }),
            animSelect('workingAnim', 'Working', workingOpts, settings.workingAnim, defaultWorking, 'working'),
            animSelect('waitingAnim', 'Waiting', waitingOpts, settings.waitingAnim, defaultWaiting, 'waiting')
          ]
        });
      }
      var waitingPreviewAnim = animName(waitingOpts, settings.waitingAnim, defaultWaiting);

      /* ---- ring around send: separate preset, colours and preview ---- */

      var sendRingSection = jsx('div', {
        key: 'send-ring',
        'data-wt-send-ring-section': true,
        'data-wt-send-ring-disabled': !sendEnabled,
        'aria-disabled': !sendEnabled,
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          minWidth: 0,
          opacity: sendEnabled ? 1 : 0.45,
          transition: 'opacity 120ms linear'
        },
        children: [
          jsx('div', {
            key: 'head',
            style: { display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap', minWidth: 0 },
            children: [
              jsx('span', {
                key: 'h',
                style: {
                  fontSize: '11px',
                  color: 'var(--ui-text-tertiary)',
                  textTransform: 'uppercase',
                  letterSpacing: '.07em'
                },
                children: 'Ring around send'
              }),
              !sendEnabled
                ? jsx('span', {
                    key: 'hint',
                    'data-wt-send-ring-hint': true,
                    style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                    children: 'Disabled — turn on “Ring around send” to customize'
                  })
                : null
            ]
          }),
          jsx('div', {
            key: 'controls',
            'data-wt-send-ring-controls': true,
            'data-wt-collapsed': !sendEnabled,
            'aria-hidden': !sendEnabled,
            style: {
              display: sendEnabled ? 'flex' : 'none',
              flexDirection: 'column',
              gap: '10px',
              minWidth: 0,
              pointerEvents: sendEnabled ? 'auto' : 'none'
            },
            children: [
              jsx('div', {
                key: 'send-presets',
                style: { display: 'flex', flexDirection: 'column', gap: '6px' },
                children: [
                  jsx('span', {
                    key: 'h',
                    style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                    children: 'Preset'
                  }),
                  jsx('div', {
                    key: 'row',
                    role: 'group',
                    'aria-label': 'Ring around send preset',
                    style: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
                    children: sendPresetButtons
                  })
                ]
              }),
              jsx('div', {
                key: 'send-slots',
                style: { display: 'flex', flexDirection: 'column', gap: '8px' },
                children: [
                  jsx('span', {
                    key: 'h',
                    style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                    children: 'Band colours (remaining time)'
                  }),
                  jsx('div', {
                    key: 'slots-row',
                    style: { display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 },
                    children: [
                      jsx('div', {
                        key: 'preview',
                        'data-wt-send-preview': true,
                        style: {
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: '4px',
                          flex: '0 0 auto'
                        },
                        children: [
                          jsx(SendRingPreview, {
                            key: 'ring',
                            slots: safeSendSlots,
                            waitingAnim: waitingPreviewAnim
                          }),
                          jsx('span', {
                            key: 'cap',
                            style: { fontSize: '11px', color: 'var(--ui-text-secondary)', whiteSpace: 'nowrap' },
                            children: 'Preview — 15s loop'
                          })
                        ]
                      }),
                      jsx('div', {
                        key: 'pickers',
                        style: { display: 'flex', flexDirection: 'column', gap: '8px', flex: '1 1 auto', minWidth: 0 },
                        children: sendSlotRows
                      })
                    ]
                  })
                ]
              })
            ]
          })
        ]
      });

      return jsx('div', {
        'data-wt-settings': 'hermes-timeout-meter',
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          padding: '2px 0',
          font: 'inherit',
          fontSize: '13px',
          color: 'var(--ui-text-primary)'
        },
        children: [
          props && props.previewModel
            ? jsx(ChatChip, { key: 'active-chip', model: props.previewModel })
            : null,
          jsx('div', {
            key: 'switches',
            style: { display: 'flex', flexDirection: 'column', gap: '10px' },
            children: [
              switchRow('chatChip', 'Chat chip', 'Chip above the composer'),
              jsx('button', {
                key: 'test',
                type: 'button',
                'data-wt-test': '15s',
                onClick: function () { runTest(); },
                style: buttonStyle(false),
                children: 'Test 15s wait'
              }),
              switchRow('sendRing', 'Ring around send', 'Ring drawn on the send button'),
              sendRingSection,
              switchRow('hideWaitingMessage', 'Hide waiting notice', 'Hide "Waiting for <model>" from the chat transcript'),
              switchRow('showModelInChip', 'Show model in chip', 'Show model name in the chip when working'),
              jsx('div', {
                key: 'timeout',
                'data-wt-clarify-section': true,
                style: { display: 'flex', flexDirection: 'column', gap: '4px' },
                children: [
                  jsx('div', {
                    key: 'row',
                    style: { display: 'flex', alignItems: 'center', gap: '8px' },
                    children: [
                      jsx('span', {
                        key: 'l',
                        style: { fontSize: '12px', color: 'var(--ui-text-secondary)' },
                        children: 'Clarify timeout'
                      }),
                      jsx('span', {
                        key: 'v',
                        'data-wt-clarify-timeout-value': true,
                        'aria-label': 'Clarify timeout in seconds (agent.clarify_timeout)',
                        style: {
                          fontFamily: MONO,
                          fontSize: '12px',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          border: '1px solid var(--ui-stroke-secondary)',
                          background: 'var(--ui-bg-elevated)',
                          color: 'var(--ui-text-primary)'
                        },
                        children: String(clarifyValue) + 's'
                      }),
                      jsx('span', {
                        key: 'unit',
                        style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                        children: 'agent.clarify_timeout'
                      })
                    ]
                  }),
                  jsx('span', {
                    key: 'effective',
                    'data-wt-clarify-effective': true,
                    style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                    children: clarifyKnown
                      ? 'Read from Hermes config — the ring fades over this span.'
                      : 'Hermes config value not read yet — using the local fallback of ' + String(clarifyValue) + 's.'
                  }),
                  jsx('span', {
                    key: 'directions',
                    'data-wt-clarify-directions': true,
                    style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                    children: 'To change how long Hermes waits, run yourself: ' +
                      'hermes config set agent.clarify_timeout <seconds> (0 = wait forever), then Refresh. ' +
                      'This plugin only reads the value; it never writes Hermes config.'
                  }),
                  jsx('div', {
                    key: 'actions',
                    style: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
                    children: [
                      jsx('button', {
                        key: 'copy',
                        type: 'button',
                        'data-wt-clarify-copy': true,
                        'aria-label': 'Copy hermes config set command for agent.clarify_timeout',
                        onClick: function () {
                          if (props && typeof props.onCopyClarifyCommand === 'function') props.onCopyClarifyCommand();
                        },
                        style: buttonStyle(false),
                        children: 'Copy command'
                      }),
                      jsx('button', {
                        key: 'refresh',
                        type: 'button',
                        'data-wt-clarify-refresh': true,
                        'aria-label': 'Refresh clarify timeout from Hermes config',
                        onClick: function () {
                          if (props && typeof props.onRefreshClarifyTimeout === 'function') props.onRefreshClarifyTimeout();
                        },
                        style: buttonStyle(false),
                        children: 'Refresh from Hermes'
                      })
                    ]
                  }),
                  clarifyStatus && clarifyStatus.message
                    ? jsx('span', {
                        key: 'status',
                        'data-wt-clarify-status': clarifyStatus.state || '',
                        role: 'status',
                        style: {
                          fontSize: '11px',
                          color: clarifyStatus.state === 'error'
                            ? 'var(--ui-red)'
                            : clarifyStatus.state === 'copied' || clarifyStatus.state === 'saved'
                              ? 'var(--ui-green)'
                              : 'var(--ui-text-secondary)'
                        },
                        children: String(clarifyStatus.message)
                      })
                    : null
                ]
              })
            ]
          }),
          animSection,
          jsx('div', {
            key: 'presets',
            style: { display: 'flex', flexDirection: 'column', gap: '6px' },
            children: [
              jsx('span', {
                key: 'h',
                style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                children: 'Preset'
              }),
              jsx('div', {
                key: 'row',
                role: 'group',
                'aria-label': 'Preset',
                style: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
                children: presetButtons
              })
            ]
          }),
          jsx('div', {
            key: 'slots',
            style: { display: 'flex', flexDirection: 'column', gap: '8px' },
            children: [
              jsx('span', {
                key: 'h',
                style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                children: 'Band colours (remaining time)'
              }),
              jsx('div', {
                key: 'slots-row',
                style: { display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 },
                children: [
                  jsx('div', {
                    key: 'preview',
                    'data-wt-preview': true,
                    style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', flex: '0 0 auto' },
                    children: [
                      jsx(AnimatedPreview, {
                        key: 'ring',
                        slots: safeSlots,
                        waitingAnim: waitingPreviewAnim
                      }),
                      jsx('span', {
                        key: 'cap',
                        style: { fontSize: '11px', color: 'var(--ui-text-secondary)', whiteSpace: 'nowrap' },
                        children: 'Preview — 15s loop'
                      })
                    ]
                  }),
                  jsx('div', {
                    key: 'pickers',
                    style: { display: 'flex', flexDirection: 'column', gap: '8px', flex: '1 1 auto', minWidth: 0 },
                    children: slotRows
                  })
                ]
              })
            ]
          })
        ]
      });
    }

    /* ---------------------------------------------------------------- Chat chip */

    function chipInfo(model) {
      var info = { title: '', detail: '', time: '', fraction: null, tone: 'ok' };
      var fromCore = null;
      if (typeof CORE.chipText === 'function' && model && model.wait) {
        try { fromCore = CORE.chipText(model.wait, Date.now()); } catch (e) { fromCore = null; }
      }
      info.title = str(model && model.title !== undefined ? model.title : (fromCore && fromCore.title)) || 'Waiting on you';
      info.detail = str(model && model.detail !== undefined ? model.detail : (fromCore && fromCore.detail));
      info.time = str(model && model.time !== undefined ? model.time : (fromCore && fromCore.time));
      var f = model && model.fraction !== undefined ? model.fraction : (fromCore ? fromCore.fraction : null);
      info.fraction = isNum(f) ? clamp01(f) : null;
      info.tone = str(model && model.tone ? model.tone : (fromCore && fromCore.tone)) || 'ok';
      return info;
    }

    function toneColor(tone) {
      if (tone === 'danger') return 'var(--ui-red)';
      if (tone === 'warn') return 'var(--ui-yellow)';
      return 'var(--ui-green)';
    }

    function ChatChip(props) {
      var model = (props && props.model) || null;
      if (!model) return null;

      var info = chipInfo(model);
      // When showModelInChip is on, no other detail is set, and the host has
      // supplied a model name, show the model name as the chip's detail text.
      var showModel = model.showModelInChip && model.hostModelName;
      var effectiveDetail = showModel && !info.detail ? String(model.hostModelName) : info.detail;
      // Pass the animation preset to ringMarkup so custom loading animations
      // (spinner, orbit, pulse-ring, etc.) can replace the default ring SVG.
      // workingAnim applies when indeterminate (busy/thinking); waitingAnim
      // when determinate (countdown with a deadline).
      var chipAnim = info.fraction === null
        ? (model.workingAnim || 'marching-ring')
        : (model.waitingAnim || 'fade-ring');
      var svg = ringMarkup(
        18,
        2,
        info.fraction,
        modelColor(model, info.fraction === null ? 1 : info.fraction),
        info.fraction === null,
        chipAnim,
        info.fraction !== null
      );

      var children = [
        jsx('span', {
          key: 'tone',
          'data-wt-tone': info.tone,
          'aria-hidden': true,
          style: {
            flex: '0 0 auto',
            width: '7px',
            height: '7px',
            borderRadius: '999px',
            background: toneColor(info.tone)
          }
        }),
        jsx('span', {
          key: 'title',
          style: {
            flex: '0 0 auto',
            fontWeight: 600,
            whiteSpace: 'nowrap',
            color: 'var(--ui-text-primary)'
          },
          children: info.title
        })
      ];

      if (effectiveDetail) {
        children.push(jsx('span', {
          key: 'detail',
          'data-wt-detail': true,
          title: effectiveDetail,
          style: {
            flex: '1 1 auto',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            color: 'var(--ui-text-secondary)'
          },
          children: effectiveDetail
        }));
      } else {
        children.push(jsx('span', { key: 'spacer', style: { flex: '1 1 auto', minWidth: 0 } }));
      }

      children.push(jsx('span', {
        key: 'time',
        'data-wt-time': true,
        style: {
          flex: '0 0 auto',
          fontFamily: MONO,
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
          color: 'var(--ui-text-secondary)'
        },
        children: info.time
      }));

      children.push(jsx('span', {
        key: 'ring',
        'data-wt-ring': true,
        'aria-hidden': true,
        style: { flex: '0 0 auto', width: '18px', height: '18px', display: 'inline-block' },
        dangerouslySetInnerHTML: { __html: svg }
      }));

      children.push(jsx('button', {
        key: 'dismiss',
        type: 'button',
        'data-wt-dismiss': true,
        'aria-label': 'Dismiss wait',
        title: 'Dismiss',
        onClick: function (ev) {
          if (typeof model.onDismiss === 'function') model.onDismiss(ev);
        },
        style: {
          flex: '0 0 auto',
          padding: '0 2px',
          border: 'none',
          background: 'transparent',
          color: 'var(--ui-text-tertiary)',
          font: 'inherit',
          fontSize: '13px',
          lineHeight: 1,
          cursor: 'pointer'
        },
        children: '\u00d7'
      }));

      return jsx('div', {
        'data-wt-chip': 'hermes-timeout-meter',
        role: 'status',
        'aria-live': 'polite',
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: '7px',
          minWidth: 0,
          maxWidth: '100%',
          boxSizing: 'border-box',
          margin: '4px 0',
          padding: '4px 8px',
          borderRadius: '8px',
          border: '1px solid var(--ui-stroke-secondary)',
          background: 'var(--ui-bg-elevated)',
          color: 'var(--ui-text-primary)',
          font: 'inherit',
          fontSize: '11.5px',
          lineHeight: '1.25',
          overflow: 'hidden'
        },
        children: children
      });
    }

    /* ------------------------------------------------------- animated preview */

    var PREVIEW_LOOP_MS = 15000;

    /**
     * The settings preview ring, looping over 15s: full at the top of each
     * loop, empty at the end, band colour following the same fraction math
     * as a real wait. Self-ticking like SendRing (interval + ref span, phase
     * from the clock) so SettingsPage stays a pure function and the host
     * ticker is not needed. First paint is the old static 62% frame.
     * `waitingAnim` picks the track animation (fade / pulse / orbit).
     */
    function AnimatedPreview(props) {
      var slots = safeSlotValues(props && props.slots);
      var waitingAnim = str(props && props.waitingAnim) || str(CORE.DEFAULT_WAITING_ANIM) || 'fade-ring';
      var ref = useRef(null);
      var liveRef = useRef(null);
      liveRef.current = { slots: slots, waitingAnim: waitingAnim };

      function frame(live) {
        var l = live || {};
        var useSlots = l.slots || slots;
        var frac = 1 - ((Date.now() % PREVIEW_LOOP_MS) / PREVIEW_LOOP_MS);
        var svg = ringMarkup(
          48,
          6,
          frac,
          rawColorFor(useSlots, frac),
          true,
          l.waitingAnim || waitingAnim,
          true
        );
        // Safe: svg comes only from CORE.ringSvg / waitingSvg (colour,
        // geometry and animation validated) via safeSvg, never from raw
        // settings strings — see SendRing.
        return svg;
      }

      useEffect(function () {
        if (typeof document === 'undefined') return undefined;
        var alive = true;
        var lastSvg = '';
        function tick() {
          if (!alive) return;
          var el = ref.current;
          if (!el) return;
          var svg = frame(liveRef.current);
          if (svg && svg !== lastSvg) { el.innerHTML = svg; lastSvg = svg; }
        }
        tick();
        var timer = setInterval(tick, 100);
        return function () { alive = false; clearInterval(timer); };
      }, []);

      return jsx('span', {
        ref: ref,
        'data-wt-ring': true,
        'aria-hidden': true,
        style: { flex: '0 0 auto', width: '48px', height: '48px', display: 'inline-block' },
        dangerouslySetInnerHTML: {
          __html: ringMarkup(48, 6, 0.62, rawColorFor(slots, 0.62), true, waitingAnim, true)
        }
      });
    }

    var ANIM_PREVIEW_SIZE = 28;
    var ANIM_PREVIEW_STROKE = 3;
    var ANIM_PREVIEW_MS = 15000;

    /**
     * Live preview for one animation dropdown, shown beside the selector:
     *   kind: 'working' -> indeterminate preview of the chosen working animation
     *   kind: 'waiting' -> 15s countdown loop with the chosen track animation
     * Self-ticking like AnimatedPreview (interval + ref span). The current
     * animation and colours are read through a ref on every tick, so picking a
     * new option repaints the preview without recreating the interval.
     */
    function AnimPreview(props) {
      var kind = str(props && props.kind) === 'waiting' ? 'waiting' : 'working';
      var anim = str(props && props.anim);
      var slots = safeSlotValues(props && props.slots);
      var ref = useRef(null);
      var liveRef = useRef(null);
      liveRef.current = { kind: kind, anim: anim, slots: slots };

      function frame(live) {
        var l = live || {};
        var useSlots = l.slots || slots;
        var useAnim = l.anim || anim;
        if (l.kind === 'waiting') {
          var frac = 1 - ((Date.now() % ANIM_PREVIEW_MS) / ANIM_PREVIEW_MS);
          return ringMarkup(
            ANIM_PREVIEW_SIZE,
            ANIM_PREVIEW_STROKE,
            frac,
            rawColorFor(useSlots, frac),
            true,
            useAnim,
            true
          );
        }
        return ringMarkup(
          ANIM_PREVIEW_SIZE,
          ANIM_PREVIEW_STROKE,
          null,
          rawColorFor(useSlots, 1),
          true,
          useAnim,
          false
        );
      }

      useEffect(function () {
        if (typeof document === 'undefined') return undefined;
        var alive = true;
        var lastSvg = '';
        function tick() {
          if (!alive) return;
          var el = ref.current;
          if (!el) return;
          var svg = frame(liveRef.current);
          if (svg && svg !== lastSvg) { el.innerHTML = svg; lastSvg = svg; }
        }
        tick();
        var timer = setInterval(tick, 100);
        return function () { alive = false; clearInterval(timer); };
      }, []);

      var label = kind === 'waiting' ? 'Waiting' : 'Working';
      return jsx('span', {
        ref: ref,
        'data-wt-anim-preview': kind,
        'data-wt-anim-name': anim,
        'aria-hidden': true,
        title: label + ' animation preview',
        style: {
          flex: '0 0 auto',
          width: ANIM_PREVIEW_SIZE + 'px',
          height: ANIM_PREVIEW_SIZE + 'px',
          display: 'inline-block'
        },
        dangerouslySetInnerHTML: { __html: frame(liveRef.current) }
      });
    }

    var SEND_PREVIEW_SIZE = 38;
    var SEND_PREVIEW_BUTTON = 32;
    var SEND_PREVIEW_STROKE = 3;

    /**
     * Live preview of the ring drawn around the composer's send button: a mock
     * send button with the send ring overlaid at the same geometry SendRing
     * uses (diameter = button + 6, 3px stroke), looping 1 -> 0 over 15s with
     * the send ring's own colours and the selected waiting track animation.
     * Self-ticking like AnimatedPreview; slots/anim are read through a ref so
     * edits to the send ring controls repaint without remounting.
     */
    function SendRingPreview(props) {
      var slots = safeSlotValues(props && props.slots);
      var waitingAnim = str(props && props.waitingAnim) || str(CORE.DEFAULT_WAITING_ANIM) || 'fade-ring';
      var ringRef = useRef(null);
      var liveRef = useRef(null);
      liveRef.current = { slots: slots, waitingAnim: waitingAnim };

      function frame(live) {
        var l = live || {};
        var useSlots = l.slots || slots;
        var frac = 1 - ((Date.now() % PREVIEW_LOOP_MS) / PREVIEW_LOOP_MS);
        return ringMarkup(
          SEND_PREVIEW_SIZE,
          SEND_PREVIEW_STROKE,
          frac,
          rawColorFor(useSlots, frac),
          true,
          l.waitingAnim || waitingAnim,
          true
        );
      }

      useEffect(function () {
        if (typeof document === 'undefined') return undefined;
        var alive = true;
        var lastSvg = '';
        function tick() {
          if (!alive) return;
          var el = ringRef.current;
          if (!el) return;
          var svg = frame(liveRef.current);
          if (svg && svg !== lastSvg) { el.innerHTML = svg; lastSvg = svg; }
        }
        tick();
        var timer = setInterval(tick, 100);
        return function () { alive = false; clearInterval(timer); };
      }, []);

      return jsx('span', {
        'data-wt-send-ring-preview': true,
        'aria-hidden': true,
        title: 'Ring around send preview',
        style: {
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '44px',
          height: '44px',
          flex: '0 0 auto'
        },
        children: [
          jsx('span', {
            key: 'btn',
            'aria-hidden': true,
            style: {
              width: SEND_PREVIEW_BUTTON + 'px',
              height: SEND_PREVIEW_BUTTON + 'px',
              borderRadius: '9px',
              background: 'var(--ui-accent)',
              color: 'var(--ui-bg-elevated)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '15px',
              lineHeight: 1,
              fontWeight: 600
            },
            children: '\u2191'
          }),
          jsx('span', {
            key: 'ring',
            ref: ringRef,
            'data-wt-send-ring-layer': true,
            'aria-hidden': true,
            style: {
              position: 'absolute',
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
              width: SEND_PREVIEW_SIZE + 'px',
              height: SEND_PREVIEW_SIZE + 'px',
              lineHeight: 0,
              pointerEvents: 'none'
            },
            dangerouslySetInnerHTML: { __html: frame(liveRef.current) }
          })
        ]
      });
    }

    /* ---------------------------------------------------------------- Send ring */

    function SendRing(props) {
      var model = (props && props.model) || null;
      var anchorRef = useRef(null);
      var overlayRef = useRef(null);
      var liveRef = useRef(null);

      // Kept current on every render so the rAF loop never needs to re-subscribe.
      var fraction = model && isNum(model.fraction) ? clamp01(model.fraction) : null;
      var sendAnim = fraction === null
        ? ((model && model.workingAnim) || 'marching-ring')
        : ((model && model.waitingAnim) || 'fade-ring');
      liveRef.current = {
        fraction: fraction,
        color: sendColorFor(model, fraction === null ? 1 : fraction),
        animate: true,
        anim: sendAnim
      };

      var active = !!model && typeof document !== 'undefined';

      useEffect(function () {
        if (!active) return undefined;
        if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return undefined;

        var alive = true;
        var raf = 0;
        var last = 0;
        var ro = null;
        var anchor = anchorRef.current;

        function findButton() {
          var a = anchorRef.current;
          if (!a || !a.parentElement) return null;
          var btn = null;
          try {
            btn = a.parentElement.querySelector('button[type="submit"]');
          } catch (e) {
            btn = null;
          }
          return btn || null;
        }

        function hide() {
          var o = overlayRef.current;
          if (!o) return;
          o.style.opacity = '0';
          o.style.width = '0px';
          o.style.height = '0px';
          if (o.innerHTML) o.innerHTML = '';
        }

        var lastSvg = '';

        function paint(btn) {
          var o = overlayRef.current;
          if (!o) return;
          var a = anchorRef.current;
          var rect = btn.getBoundingClientRect ? btn.getBoundingClientRect() : null;
          var arect = a && a.getBoundingClientRect ? a.getBoundingClientRect() : null;
          if (!rect || !arect || (!rect.width && !rect.height)) { hide(); return; }
          var live = liveRef.current || { fraction: null, color: 'var(--ui-accent)', animate: true, anim: 'marching-ring' };
          var size = Math.max(8, Math.round(rect.height) + 6);
          var svg = ringMarkup(size, 3, live.fraction, live.color, true, live.anim, live.fraction !== null);
          if (!svg) { hide(); return; }
          // Safe: `svg` comes from CORE.ringSvg, which validates colour/geometry via
          // resolveColor, and safeSvg() additionally refuses <script>/on*/javascript:.
          // Compare against what WE last wrote, not o.innerHTML: the browser
          // normalises markup, so that comparison is never equal and every tick
          // rewrote the SVG, restarting the march animation 10x a second.
          if (lastSvg !== svg) { o.innerHTML = svg; lastSvg = svg; }
          // Offsets are measured against our own anchor, and the overlay sits absolutely
          // inside it. Viewport coordinates would break under a transformed ancestor,
          // where `position: fixed` resolves against that ancestor instead of the window.
          var left = (rect.left + rect.width / 2) - arect.left - size / 2;
          var top = (rect.top + rect.height / 2) - arect.top - size / 2;
          o.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
          o.style.width = size + 'px';
          o.style.height = size + 'px';
          o.style.opacity = '1';
        }

        // ~10fps: rAF ticks at display speed, but we only measure/paint every 100ms.
        function tick(ts) {
          if (!alive) return;
          raf = window.requestAnimationFrame(tick);
          if (last && ts - last < 100) return;
          last = ts;
          var btn = findButton();
          if (!btn) { hide(); return; }
          paint(btn);
        }

        function invalidate() { last = 0; }

        if (anchor && typeof window.ResizeObserver === 'function') {
          try {
            ro = new window.ResizeObserver(invalidate);
            ro.observe(anchor);
          } catch (e) { ro = null; }
        }
        window.addEventListener('resize', invalidate);
        window.addEventListener('scroll', invalidate, true);
        raf = window.requestAnimationFrame(tick);

        return function cleanup() {
          alive = false;
          if (raf) window.cancelAnimationFrame(raf);
          if (ro && typeof ro.disconnect === 'function') ro.disconnect();
          window.removeEventListener('resize', invalidate);
          window.removeEventListener('scroll', invalidate, true);
          var o = overlayRef.current;
          if (o) {
            o.innerHTML = '';
            o.style.opacity = '0';
          }
        };
      }, [active]);

      if (!model) return null;
      if (typeof document === 'undefined') return null;

      return jsx('span', {
        ref: anchorRef,
        'data-wt-anchor': 'hermes-timeout-meter',
        'aria-hidden': true,
        style: {
          display: 'inline-block',
          position: 'relative',
          flex: '0 0 auto',
          width: 0,
          height: 0,
          margin: 0,
          padding: 0,
          border: 0,
          overflow: 'visible',
          pointerEvents: 'none'
        },
        children: jsx('span', {
          key: 'overlay',
          ref: overlayRef,
          'data-wt-ring-overlay': true,
          'aria-hidden': true,
          style: {
            position: 'absolute',
            left: 0,
            top: 0,
            width: '0px',
            height: '0px',
            opacity: 0,
            pointerEvents: 'none',
            zIndex: 4,
            willChange: 'transform'
          }
        })
      });
    }

    /* ------------------------------------------------------------------- STYLE */

    var CSS = [
      // Indeterminate march. CORE.ringSvg also emits its own inline
      // `@keyframes wt-ring-march` for the SVG; this mounted copy is the shared
      // fallback the host relies on (and the name the contract pins).
      '@keyframes wt-march{',
      '  0%{stroke-dashoffset:0}',
      '  100%{stroke-dashoffset:-72}',
      '}',
      '@keyframes wt-spin{to{stroke-dashoffset:-72}}',
      '@keyframes wt-orbit{to{stroke-dashoffset:-72}}',
      '@keyframes wt-pulse{0%,100%{opacity:0.25}50%{opacity:1}}',
      '@keyframes wt-bounce1{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}',
      '@keyframes wt-bounce2{0%,100%{transform:translateY(-3px)}50%{transform:translateY(0)}}',
      '@keyframes wt-bounce3{0%,100%{transform:translateY(-1.5px)}50%{transform:translateY(-4.5px)}}',
      '.wt-spin{animation:wt-spin 1.2s steps(29) infinite;transform-origin:50% 50%}',
      '.wt-orbit{animation:wt-orbit 2.2s steps(53) infinite;transform-origin:50% 50%}',
      '.wt-pulse{animation:wt-pulse 1.5s ease-in-out infinite}',
      '.wt-b1{animation:wt-bounce1 0.6s ease-in-out infinite}',
      '.wt-b2{animation:wt-bounce2 0.6s ease-in-out infinite 0.15s}',
      '.wt-b3{animation:wt-bounce3 0.6s ease-in-out infinite 0.3s}',
      '.wt-ptrack{animation:wt-pulse 2s ease-in-out infinite}',
      '.wt-otrack{animation:wt-orbit 4s linear infinite;transform-origin:50% 50%}',
      '[data-wt-ring] svg,',
      '[data-wt-ring-overlay] svg{display:block;overflow:visible}',
      '[data-wt-ring] circle,',
      '[data-wt-ring-overlay] circle{transition: stroke 600ms ease}',
      '[data-wt-chip] [data-wt-dismiss]:hover{color:var(--ui-text-primary)}',
      // Hide core waiting rows when the plugin's hideWaitingMessage toggle is on.
      // The body data attribute is managed by host.js syncHideStyle().
      '[data-wt-hide-waiting] [data-slot="aui_response-loading"],',
      '[data-wt-hide-waiting] [data-slot="aui_turn-activity"]{display:none!important}',
      '@media (prefers-reduced-motion: reduce){',
      '  [data-wt-ring] circle,',
      '  [data-wt-ring-overlay] circle{transition:none!important}',
      '  .wt-ring-march{animation:none!important}',
      '}'
    ].join('\n');

    function STYLE() {
      return jsx('style', {
        'data-wt-style': 'hermes-timeout-meter',
        dangerouslySetInnerHTML: { __html: CSS }
      });
    }

    return {
      SettingsPage: SettingsPage,
      ChatChip: ChatChip,
      AnimatedPreview: AnimatedPreview,
      AnimPreview: AnimPreview,
      SendRingPreview: SendRingPreview,
      SendRing: SendRing,
      STYLE: STYLE
    };
  }

  return {
    create: create,
    BAND_LABELS: BAND_LABELS
  };
})();

// ---- src/host.js ----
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
    // The ring drawn around the send button keeps its own preset and band
    // colours so it can be styled separately from the waiting/chip ring.
    sendPreset: 'four',
    sendSlots: ['accent', 'green', 'yellow', 'red'],
    // Fade duration for a wait that reports `waiting`. It mirrors the real
    // deadline, `agent.clarify_timeout`: on start (and on Refresh in the
    // settings page) the host reads that value back with config.get and
    // syncs this to it. The plugin never writes Hermes config itself — the
    // settings page shows the value and the command that changes it. This
    // constant is only the fallback for when no config read answers.
    timeoutSec: 600,
    // Hide the core "Waiting for <model>" message from the chat transcript
    // (data-slot="aui_response-loading" and aui_turn-activity rows). The
    // chip can show model info instead when showModelInChip is on.
    hideWaitingMessage: false,
    // Show the model name in the chip when the agent is busy working.
    showModelInChip: true,
    // Animation preset for the working (busy/thinking) state.
    workingAnim: 'marching-ring',
    // Animation preset for the waiting (countdown) state.
    waitingAnim: 'fade-ring',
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

  function cloneSettings(input) {
    const base = input && typeof input === 'object' ? input : {};
    return {
      enabled: base.enabled !== false,
      chatChip: base.chatChip !== false,
      sendRing: base.sendRing !== false,
      preset: typeof base.preset === 'string' ? base.preset : DEFAULT_SETTINGS.preset,
      slots: Array.isArray(base.slots) && base.slots.length === 4
        ? base.slots.slice(0, 4)
        : DEFAULT_SETTINGS.slots.slice(),
      // Older stored settings have no send-ring keys: start the send ring from
      // the waiting ring's current preset/slots so its look does not jump.
      sendPreset: typeof base.sendPreset === 'string'
        ? base.sendPreset
        : (typeof base.preset === 'string' ? base.preset : DEFAULT_SETTINGS.sendPreset),
      sendSlots: Array.isArray(base.sendSlots) && base.sendSlots.length === 4
        ? base.sendSlots.slice(0, 4)
        : (Array.isArray(base.slots) && base.slots.length === 4
          ? base.slots.slice(0, 4)
          : DEFAULT_SETTINGS.sendSlots.slice()),
      timeoutSec: Number.isFinite(Number(base.timeoutSec))
        ? Math.min(Math.max(Number(base.timeoutSec), 0), 86400)
        : DEFAULT_SETTINGS.timeoutSec,
      hideWaitingMessage: base.hideWaitingMessage === true,
      showModelInChip: base.showModelInChip !== false,
      workingAnim: typeof base.workingAnim === 'string' && typeof core !== 'undefined' && core && core.WORKING_ANIMS && core.WORKING_ANIMS[base.workingAnim]
        ? base.workingAnim
        : DEFAULT_SETTINGS.workingAnim,
      waitingAnim: typeof base.waitingAnim === 'string' && typeof core !== 'undefined' && core && core.WAITING_ANIMS && core.WAITING_ANIMS[base.waitingAnim]
        ? base.waitingAnim
        : DEFAULT_SETTINGS.waitingAnim,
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
    let preview = null;
    const waits = new Map();
    const eventOffs = [];
    const mounts = new Map();
    let settingsPageDisposer = null;

    function storedSettings() {
      try {
        if (ctx && ctx.storage && isFn(ctx.storage.get)) {
          const raw = ctx.storage.get('settings', DEFAULT_SETTINGS);
          if (raw && typeof raw === 'object') return cloneSettings(raw);
        }
      } catch (err) {
        /* fall through to defaults */
      }
      return cloneSettings(DEFAULT_SETTINGS);
    }

    const store = atom({
      wait: null,
      model: null,
      settings: storedSettings(),
      // The model name from host.state.model, read on every publish() tick.
      hostModelName: '',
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
        hostModelName: '',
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
      const prev = readState().settings || cloneSettings(DEFAULT_SETTINGS);
      const merged = Object.assign({}, prev, patch || {});
      const next = cloneSettings(merged);
      if (patch && patch.preset && !patch.slots) {
        const fromPreset = presetSlots(next.preset);
        if (fromPreset) next.slots = fromPreset;
      }
      if (patch && patch.sendPreset && !patch.sendSlots) {
        const fromSendPreset = presetSlots(next.sendPreset);
        if (fromSendPreset) next.sendSlots = fromSendPreset;
      }
      if (core.PRESETS && !core.PRESETS[next.preset]) {
        next.preset = core.DEFAULT_PRESET || DEFAULT_SETTINGS.preset;
      }
      if (core.PRESETS && !core.PRESETS[next.sendPreset]) {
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
      const titles = { clarify: 'Waiting on you', approval: 'Approval needed', generic: 'Waiting on you', gate: 'Waiting on you', busy: 'Working' };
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
        time: wait.endsAt != null
          ? fallbackClock(wait.endsAt - at)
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
      let color = 'accent';
      let sendColor = 'accent';
      if (isFn(core.slotColor)) {
        try {
          if (fraction != null) color = core.slotColor(settings.slots, fraction);
          sendColor = core.slotColor(settings.sendSlots || settings.slots, fraction == null ? 1 : fraction);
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
      if (wait.endsAt == null) return true;
      return now() < wait.endsAt;
    }

    function pickActive() {
      if (preview && isLive(preview)) return preview;
      const focus = focusedId();
      let best = null;
      waits.forEach((w) => {
        if (focus && w.sessionId && w.sessionId !== focus) return;
        if (!best || w.startedAt >= best.startedAt) best = w;
      });
      if (best) return best;
      if (generic && (!focus || generic.sessionId === focus)) return generic;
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

    function currentHostModelName() {
      var name = '';
      try {
        var ma = host.state && host.state.model;
        if (ma && isFn(ma.get)) {
          var v = ma.get();
          if (v != null && v !== '') name = String(v);
        }
      } catch (e) { /* best effort */ }
      return name;
    }

    function publish() {
      const focus = focusedId();
      if (focus !== lastFocused) {
        lastFocused = focus;
        if (generic && generic.sessionId !== focus) generic = null;
        if (preview && preview.sessionId !== focus) preview = null;
      }
      if (preview && preview.endsAt != null && now() >= preview.endsAt) preview = null;

      const current = readState();
      const wait = pickActive();
      const model = buildModel(wait, current.settings || DEFAULT_SETTINGS);
      const hostModelName = currentHostModelName();
      if (model) {
        model.hostModelName = hostModelName;
        model.showModelInChip = (current.settings || DEFAULT_SETTINGS).showModelInChip !== false;
        model.workingAnim = (current.settings || DEFAULT_SETTINGS).workingAnim;
        model.waitingAnim = (current.settings || DEFAULT_SETTINGS).waitingAnim;
      }
      const next = {
        wait: wait,
        model: model,
        settings: current.settings || DEFAULT_SETTINGS,
        hostModelName: hostModelName,
        clarifyTimeout: current.clarifyTimeout != null ? current.clarifyTimeout : null,
        clarifyStatus: current.clarifyStatus || null,
      };
      if (current.wait !== next.wait || current.model !== next.model) store.set(next);
      ensureTicker(!!wait);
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
      else if (active && active.source === 'poll') generic = null;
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

    function hasFocusedEventWait(focus) {
      let found = false;
      waits.forEach((w) => {
        if (focus && w.sessionId && w.sessionId !== focus) return;
        found = true;
      });
      return found;
    }

    function pollOnce() {
      const focus = focusedId();
      if (!focus) return Promise.resolve(null);
      // Only an event-derived wait outranks the poll: it carries a real deadline.
      // A poll-derived wait must not suppress the next poll, or a gate would never
      // notice that it had been answered.
      if (hasFocusedEventWait(focus)) {
        if (generic && generic.sessionId === focus) {
          generic = null;
          publish();
        }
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
          if (disposed) return null;
          const sessions = res && Array.isArray(res.sessions) ? res.sessions : [];
          const row = sessions.filter((s) => s && String(s.id) === focus)[0] || null;
          const status = row ? String(row.status) : '';
          const waiting = status === 'waiting';
          const busy = status === 'working';

          if (waiting) {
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
          } else if (busy) {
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
          } else if (generic && generic.sessionId === focus) {
            generic = null;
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
      return jsx(ui.SendRing, { model: s.model });
    }

    function settingsView(s) {
      if (!isFn(ui.SettingsPage)) return null;
      return jsx(ui.SettingsPage, {
        settings: (s && s.settings) || cloneSettings(DEFAULT_SETTINGS),
        setSettings: setSettings,
        preview: previewWait,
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

    function syncHideStyle() {
      try {
        var s = started ? readState().settings || DEFAULT_SETTINGS : DEFAULT_SETTINGS;
        if (typeof document !== 'undefined' && document.body) {
          if (s.hideWaitingMessage) {
            document.body.dataset.wtHideWaiting = 'true';
          } else {
            delete document.body.dataset.wtHideWaiting;
          }
        }
      } catch (e) { /* best effort */ }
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
      syncHideStyle();
    }

    function setSettings(patch) {
      const next = normalizeSettings(patch);
      const current = readState();
      store.set({
        wait: current.wait,
        model: current.model,
        settings: next,
        hostModelName: current.hostModelName || '',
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
        hostModelName: current.hostModelName || '',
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
            if (disposed || !res || res.error) return null;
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
            if (disposed) return null;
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
            if (disposed) return null;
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
        if (n !== null || disposed) return n;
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
        hostModelName: current.hostModelName || '',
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
          icon: 'timer',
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
      mount('cmd-hide-waiting', 'toggle-hide-waiting', paletteCommand(
        'toggle-hide-waiting',
        'Hermes Timeout Meter: toggle hide waiting message',
        () => toggleFlag('hideWaitingMessage')
      ));
      mount('cmd-show-model', 'toggle-show-model', paletteCommand(
        'toggle-show-model',
        'Hermes Timeout Meter: toggle show model in chip',
        () => toggleFlag('showModelInChip')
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
      bindEvents();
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
      Array.from(mounts.keys()).forEach(unmount);
      if (settingsPageDisposer) {
        try {
          settingsPageDisposer();
        } catch (err) {
          /* ignore */
        }
        settingsPageDisposer = null;
      }
      // Remove the data attribute that hides core waiting messages.
      try {
        if (typeof document !== 'undefined' && document.body) {
          delete document.body.dataset.wtHideWaiting;
        }
      } catch (e) { /* best effort */ }
      persistSettings(readState().settings);
      waits.clear();
      generic = null;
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

const __WT_UI_INSTANCE = WT_UI && typeof WT_UI.create === 'function'
  ? WT_UI.create({
      jsx: jsx,
      atom: atom,
      useValue: useValue,
      useRef: useRef,
      useEffect: useEffect,
      CORE: WT_CORE,
    })
  : WT_UI;

const __WT_PLUGIN = {
  id: 'hermes-timeout-meter',
  name: 'Hermes Timeout Meter',
  register(ctx) {
    if (!ctx || typeof ctx.register !== 'function') return null;
    const areaNames = {
      composerTop: (COMPOSER_AREAS && COMPOSER_AREAS.top) || 'composer.top',
      composerActions: (COMPOSER_AREAS && COMPOSER_AREAS.actions) || 'composer.actions',
      palette: PALETTE_AREA || 'palette',
    };
    const instance = WT_HOST.create(ctx, {
      host: host,
      jsx: jsx,
      atom: atom,
      useValue: useValue,
      CORE: WT_CORE,
      UI: __WT_UI_INSTANCE,
      areas: areaNames,
    });
    instance.start();
    if (typeof ctx.onDispose === 'function') ctx.onDispose(() => instance.stop());
    // Returned for tests and for a host that wants the handle; nothing is written
    // onto ctx, which belongs to the app.
    return instance;
  },
};

export default __WT_PLUGIN;
