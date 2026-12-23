// hermes-timeout-meter — generated bundle. Do not edit; edit src/ and run build.mjs.
import { atom, useValue, PALETTE_AREA, COMPOSER_AREAS, host } from '@hermes/plugin-sdk';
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
    if (value === null || value === undefined || typeof value === 'boolean') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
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
          '<circle data-wt-arc="1" cx="' + cx + '" cy="' + cx + '" r="' + rr + '" fill="none" stroke="' + color +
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
    'bounce-dots': { label: 'Bounce Dots' },
    'grid-sweep': { label: 'Grid: Column Wave' },
    'grid-diagonal': { label: 'Grid: Diagonal Wave' },
    'grid-perimeter': { label: 'Grid: Perimeter Pulse' },
    'grid-shimmer': { label: 'Grid: Soft Shimmer' },
    'grid-checker': { label: 'Grid: Diagonal Checker' },
    'orb-flare': { label: 'Orb: Solar Flare' },
    'orb-bands': { label: 'Orb: Wave Bands' },
    'orb-streaks': { label: 'Orb: Mist Streaks' },
    'orb-halo': { label: 'Orb: Halo Ring' },
    'orb-radial': { label: 'Orb: Radial Core' },
    'dots-sparse': { label: 'Particles: Sparse Sphere' },
    'dots-mesh': { label: 'Particles: Swirling Mesh' },
    'dots-spiral': { label: 'Particles: Spiral Sphere' },
    'dots-bands': { label: 'Particles: Wave Sphere' },
    'dots-orbital': { label: 'Particles: Orbital Rings' }
  };

  const DEFAULT_WORKING_ANIM = 'marching-ring';

  /** Ring-only working animation identifiers for the ring around send. */
  const SEND_WORKING_ANIMS = {
    'none': { label: 'None (off)' },
    'marching-ring': { label: 'Marching Ring' },
    'spinner': { label: 'Spinner' },
    'orbit': { label: 'Orbit' },
    'pulse-ring': { label: 'Pulse Ring' }
  };

  const DEFAULT_SEND_WORKING_ANIM = 'none';

  /** Idle animation identifiers: 'none' (off) plus every working animation. */
  const IDLE_ANIMS = Object.assign({ none: { label: 'None (off)' } }, WORKING_ANIMS);

  const DEFAULT_IDLE_ANIM = 'none';

  /** Waiting animation identifiers (determinate, for countdown ring track). */
  const WAITING_ANIMS = {
    'fade-ring': { label: 'Fade Ring' },
    'pulse-track': { label: 'Pulse Track' },
    'orbit-track': { label: 'Orbit Track' }
  };

  const DEFAULT_WAITING_ANIM = 'fade-ring';

  /** Helper: rotate a 3D point around X, then Y, then Z. */
  function rot3D(x, y, z, ax, ay, az) {
    let cx = Math.cos(ax), sx = Math.sin(ax);
    let y1 = y * cx - z * sx;
    let z1 = y * sx + z * cx;
    let cy = Math.cos(ay), sy = Math.sin(ay);
    let x2 = x * cy + z1 * sy;
    let z2 = -x * sy + z1 * cy;
    let cz = Math.cos(az), sz = Math.sin(az);
    let x3 = x2 * cz - y1 * sz;
    let y3 = x2 * sz + y1 * cz;
    return { x: x3, y: y3, z: z2 };
  }

  /** Render a 5x5 rounded-square pixel-grid loading indicator. */
  function renderGridAnim(out, anim, size, color, track, phase) {
    const pad = size * 0.08;
    const inner = size - 2 * pad;
    const gap = inner * 0.06;
    const cell = (inner - 4 * gap) / 5;
    const rx = cell * 0.22;
    const t = phase * 2 * Math.PI;
    const mix = Math.sin(phase * Math.PI);
    const wDiag = Math.pow(0.5 + 0.5 * Math.cos(t * 2), 1.5);
    const wCheck = 1 - wDiag;
    const cosA = Math.cos(t);
    const sinA = Math.sin(t);

    for (let r = 0; r < 5; r += 1) {
      for (let c = 0; c < 5; c += 1) {
        let val = 0.3;
        if (anim === 'grid-sweep') {
          const colWave = 0.5 + 0.5 * Math.cos((c / 5) * 2 * Math.PI - t);
          val = Math.pow(colWave, 1.35) * (0.88 + 0.12 * (1 - Math.abs(r - 2) / 2));
        } else if (anim === 'grid-diagonal') {
          const nx = (c - 2) / 2;
          const ny = (r - 2) / 2;
          const proj = nx * cosA + ny * sinA;
          val = Math.pow(0.5 + 0.5 * Math.cos(proj * 2.2 - t * 2), 1.4);
        } else if (anim === 'grid-perimeter') {
          const ring = Math.max(Math.abs(r - 2), Math.abs(c - 2)) / 2;
          const radial = 0.5 + 0.5 * Math.cos((1 - ring) * Math.PI - t);
          const swirl = 0.5 + 0.5 * Math.sin(Math.atan2(r - 2, c - 2) + t);
          val = clamp01(radial * (1 - 0.35 * mix) + swirl * 0.45 * mix * (1 - ring * 0.5));
        } else if (anim === 'grid-shimmer') {
          const centerBias = 1 - Math.abs(c - 2) * 0.22;
          const ripple = 0.5 + 0.5 * Math.cos((r - 2) * 0.85 - t) * Math.cos((c - 2) * 0.55 + t * 0.5);
          val = clamp01(0.22 + 0.78 * centerBias * ripple);
        } else {
          // grid-checker
          const diag = 1 - Math.min(1, Math.abs((r + c) - 4) / 2.2);
          const isEven = (r + c) % 2 === 0;
          const checkWave = Math.sin(t) >= 0 ? (isEven ? 1 : 0.15) : (isEven ? 0.15 : 1);
          const drift = 0.65 + 0.35 * Math.sin(r * 1.1 - c * 0.9 + t);
          val = clamp01(diag * wDiag + checkWave * drift * wCheck);
        }

        const x = pad + c * (cell + gap);
        const y = pad + r * (cell + gap);
        const xs = num(x);
        const ys = num(y);
        const cs = num(cell);
        const rxs = num(rx);
        const op = clamp01(0.14 + 0.86 * val);

        out.push(
          '<rect x="' + xs + '" y="' + ys + '" width="' + cs + '" height="' + cs +
            '" rx="' + rxs + '" fill="' + track + '" opacity="0.22" stroke="none"/>',
          '<rect x="' + xs + '" y="' + ys + '" width="' + cs + '" height="' + cs +
            '" rx="' + rxs + '" fill="' + color + '" opacity="' + num(op) + '" stroke="none"/>'
        );
        if (val > 0.72) {
          out.push(
            '<rect x="' + xs + '" y="' + ys + '" width="' + cs + '" height="' + cs +
              '" rx="' + rxs + '" fill="#ffffff" opacity="' + num((val - 0.72) * 0.7) + '" stroke="none"/>'
          );
        }
      }
    }
  }

  /** Render one of the 5 glowing plasma / mist orb indicators. */
  function renderOrbAnim(out, anim, size, color, phase, scope) {
    const c = size / 2;
    const orbR = size * 0.39;
    const t = phase * 2 * Math.PI;
    const deg = phase * 360;
    const uid = anim + '-' + Math.round(size) + (scope ? '-' + scope : '');
    const clipId = 'wt-c-' + uid;
    const blurSoftId = 'wt-b-' + uid;
    const blurFineId = 'wt-bs-' + uid;
    const blurSoft = Math.max(0.8, size * 0.085);
    const blurFine = Math.max(0.45, size * 0.042);
    const cx = num(c);

    out.push(
      '<defs>' +
        '<clipPath id="' + clipId + '"><circle cx="' + cx + '" cy="' + cx + '" r="' + num(orbR) + '"/></clipPath>' +
        '<filter id="' + blurSoftId + '" x="-45%" y="-45%" width="190%" height="190%"><feGaussianBlur stdDeviation="' + num(blurSoft) + '"/></filter>' +
        '<filter id="' + blurFineId + '" x="-45%" y="-45%" width="190%" height="190%"><feGaussianBlur stdDeviation="' + num(blurFine) + '"/></filter>' +
      '</defs>'
    );

    // Soft outer halo tinted by the chosen overlay color
    out.push(
      '<circle cx="' + cx + '" cy="' + cx + '" r="' + num(orbR * 1.06) + '" fill="' + color +
        '" opacity="0.48" filter="url(#' + blurSoftId + ')" stroke="none"/>'
    );

    // Clipped luminous orb interior
    out.push('<g clip-path="url(#' + clipId + ')">');
    out.push(
      '<circle cx="' + cx + '" cy="' + cx + '" r="' + num(orbR) + '" fill="' + color + '" opacity="0.78" stroke="none"/>'
    );

    if (anim === 'orb-flare') {
      // Bright luminous core + swirling wispy flares along the outer rim
      out.push(
        '<circle cx="' + cx + '" cy="' + cx + '" r="' + num(orbR * 0.68) + '" fill="#ffffff" opacity="0.46" filter="url(#' + blurSoftId + ')" stroke="none"/>'
      );
      for (let i = 0; i < 3; i += 1) {
        const a = t + (i * 2 * Math.PI) / 3;
        const fx = c + Math.cos(a) * orbR * 0.56;
        const fy = c + Math.sin(a) * orbR * 0.56;
        const rot = (a * 180) / Math.PI + 90;
        const op = 0.42 + 0.32 * (0.5 + 0.5 * Math.sin(t + i * 2.1));
        out.push(
          '<ellipse cx="' + num(fx) + '" cy="' + num(fy) + '" rx="' + num(orbR * 0.52) + '" ry="' + num(orbR * 0.2) +
            '" fill="#ffffff" opacity="' + num(op) + '" transform="rotate(' + num(rot) + ' ' + num(fx) + ' ' + num(fy) +
            ')" filter="url(#' + blurFineId + ')" stroke="none"/>'
        );
      }
    } else if (anim === 'orb-bands') {
      // Soft wavy horizontal/tilted bands pulsing across the orb's face
      const tilt = -12 + 8 * Math.sin(t);
      out.push('<g transform="rotate(' + num(tilt) + ' ' + cx + ' ' + cx + ')">');
      for (let i = 0; i < 3; i += 1) {
        const offset = ((i - 1) * 0.48 + 0.26 * Math.sin(t + i * 1.9)) * orbR;
        const bandY = c + offset;
        const op = 0.36 + 0.36 * (0.5 + 0.5 * Math.cos(t * 2 + i * 2.1));
        out.push(
          '<ellipse cx="' + cx + '" cy="' + num(bandY) + '" rx="' + num(orbR * 1.15) + '" ry="' + num(orbR * 0.22) +
            '" fill="#ffffff" opacity="' + num(op) + '" filter="url(#' + blurFineId + ')" stroke="none"/>'
        );
      }
      out.push('</g>');
    } else if (anim === 'orb-streaks') {
      // Pale glowing sphere with shifting internal light streaks that fade & reform
      out.push(
        '<circle cx="' + cx + '" cy="' + cx + '" r="' + num(orbR * 0.85) + '" fill="#ffffff" opacity="0.28" filter="url(#' + blurSoftId + ')" stroke="none"/>'
      );
      for (let i = 0; i < 3; i += 1) {
        const a = t + i * 2.094;
        const sx = c + Math.cos(a) * orbR * 0.22;
        const sy = c + Math.sin(a) * orbR * 0.22;
        const rot = deg + i * 60;
        const op = 0.2 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t + i * 2.094), 1.4);
        out.push(
          '<ellipse cx="' + num(sx) + '" cy="' + num(sy) + '" rx="' + num(orbR * 0.88) + '" ry="' + num(orbR * 0.16) +
            '" fill="#ffffff" opacity="' + num(op) + '" transform="rotate(' + num(rot) + ' ' + num(sx) + ' ' + num(sy) +
            ')" filter="url(#' + blurFineId + ')" stroke="none"/>'
        );
      }
    } else if (anim === 'orb-halo') {
      // Smooth bright orb with luminous outer ring and gentle misty center streaks
      const ringOp = 0.55 + 0.25 * (0.5 + 0.5 * Math.cos(t));
      out.push(
        '<circle cx="' + cx + '" cy="' + cx + '" r="' + num(orbR * 0.8) + '" fill="none" stroke="#ffffff" stroke-width="' +
          num(Math.max(1, orbR * 0.24)) + '" opacity="' + num(ringOp) + '" filter="url(#' + blurFineId + ')"/>'
      );
      for (let i = 0; i < 2; i += 1) {
        const dx = Math.cos(t + i * Math.PI) * orbR * 0.2;
        const dy = Math.sin(t + i * Math.PI) * orbR * 0.16;
        out.push(
          '<ellipse cx="' + num(c + dx) + '" cy="' + num(c + dy) + '" rx="' + num(orbR * 0.65) + '" ry="' + num(orbR * 0.24) +
            '" fill="#ffffff" opacity="0.34" transform="rotate(' + num(deg * 0.5 + i * 90) + ' ' + cx + ' ' + cx +
            ')" filter="url(#' + blurSoftId + ')" stroke="none"/>'
        );
      }
    } else {
      // orb-radial: intense bright core + swirling radial mist highlights around perimeter
      out.push(
        '<circle cx="' + cx + '" cy="' + cx + '" r="' + num(orbR * 0.52) + '" fill="#ffffff" opacity="0.78" filter="url(#' + blurSoftId + ')" stroke="none"/>'
      );
      for (let i = 0; i < 5; i += 1) {
        const a = t + (i * 2 * Math.PI) / 5;
        const rx2 = c + Math.cos(a) * orbR * 0.48;
        const ry2 = c + Math.sin(a) * orbR * 0.48;
        const rot = (a * 180) / Math.PI;
        const op = 0.26 + 0.38 * (0.5 + 0.5 * Math.sin(t * 2 + i * 1.256));
        out.push(
          '<ellipse cx="' + num(rx2) + '" cy="' + num(ry2) + '" rx="' + num(orbR * 0.44) + '" ry="' + num(orbR * 0.15) +
            '" fill="#ffffff" opacity="' + num(op) + '" transform="rotate(' + num(rot) + ' ' + num(rx2) + ' ' + num(ry2) +
            ')" filter="url(#' + blurFineId + ')" stroke="none"/>'
        );
      }
    }

    out.push('</g>');
    // Crisp subtle rim highlight
    out.push(
      '<circle cx="' + cx + '" cy="' + cx + '" r="' + num(orbR) + '" fill="none" stroke="#ffffff" stroke-width="' +
        num(Math.max(0.5, size * 0.025)) + '" opacity="0.28"/>'
    );
  }

  /** Render one of the 5 3D particle sphere / orbital ring indicators. */
  function renderDotsAnim(out, anim, size, color, phase) {
    const c = size / 2;
    const R = size * 0.42;
    const t = phase * 2 * Math.PI;
    const pts = [];
    let dotScale = 0.025;
    let minOp = 0.2;
    let maxOp = 0.95;

    if (anim === 'dots-sparse') {
      // Sparse, subtle dotted spherical cluster gently rotating in 3D
      dotScale = 0.022;
      minOp = 0.12;
      maxOp = 0.58;
      const n = 36;
      const golden = Math.PI * (3 - Math.sqrt(5));
      const ax = 0.35 * Math.sin(t);
      for (let i = 0; i < n; i += 1) {
        const y0 = 1 - (i / (n - 1)) * 2;
        const rad = Math.sqrt(Math.max(0, 1 - y0 * y0));
        const theta = golden * i;
        const breathe = 0.9 + 0.1 * Math.sin(t + i * 0.7);
        const p = rot3D(Math.cos(theta) * rad * breathe, y0 * breathe, Math.sin(theta) * rad * breathe, ax, t, 0);
        pts.push(p);
      }
    } else if (anim === 'dots-mesh') {
      // Medium-density swirling mesh-like arcs rotating & morphing in 3D
      dotScale = 0.025;
      minOp = 0.2;
      maxOp = 0.92;
      const arcs = 4;
      const perArc = 14;
      const ax = 0.42 + 0.24 * Math.cos(t);
      for (let a = 0; a < arcs; a += 1) {
        const baseLon = (a * Math.PI) / arcs;
        for (let i = 0; i < perArc; i += 1) {
          const u = (i / perArc) * 2 * Math.PI;
          const wave = 0.26 * Math.sin(u * 2 + t + a * 1.5);
          const lat = Math.sin(u) * 0.85 + wave * 0.35;
          const lon = baseLon + u + wave;
          const cl = Math.cos(lat);
          const p = rot3D(cl * Math.cos(lon), Math.sin(lat), cl * Math.sin(lon), ax, t, 0.2 * Math.sin(t));
          pts.push(p);
        }
      }
    } else if (anim === 'dots-spiral') {
      // Dense 3D sphere of bright dots along curved spiral/meridian lines
      dotScale = 0.025;
      minOp = 0.18;
      maxOp = 0.96;
      const arms = 6;
      const perArm = 12;
      for (let a = 0; a < arms; a += 1) {
        const armAngle = (a * 2 * Math.PI) / arms;
        for (let i = 0; i < perArm; i += 1) {
          const v = (i + 0.5) / perArm;
          const phi = (v - 0.5) * Math.PI * 0.92;
          const theta = armAngle + phi * 1.45;
          const cp = Math.cos(phi);
          const p = rot3D(cp * Math.cos(theta), Math.sin(phi), cp * Math.sin(theta), 0.45, t, 0.18);
          pts.push(p);
        }
      }
    } else if (anim === 'dots-bands') {
      // Vivid 3D sphere of bright dots grouped in undulating, swirling wave bands
      dotScale = 0.028;
      minOp = 0.26;
      maxOp = 1.0;
      const bands = 4;
      const perBand = 16;
      const ax = 0.28 * Math.sin(t);
      for (let b = 0; b < bands; b += 1) {
        const baseLat = ((b + 0.5) / bands - 0.5) * Math.PI * 0.78;
        for (let i = 0; i < perBand; i += 1) {
          const lon = (i / perBand) * 2 * Math.PI + b * 0.35;
          const lat = clamp(baseLat + 0.28 * Math.sin(lon * 2 + t), -1.45, 1.45);
          const cl = Math.cos(lat);
          const p = rot3D(cl * Math.cos(lon), Math.sin(lat), cl * Math.sin(lon), ax, t, 0);
          pts.push(p);
        }
      }
    } else {
      // dots-orbital: 3 intersecting 3D circular/elliptical dotted rings tumbling like a gyroscope
      dotScale = 0.021;
      minOp = 0.22;
      maxOp = 0.95;
      const rings = 3;
      const perRing = 28;
      const configs = [
        { ax: 0.95 + t, ay: t, az: 0.2 },
        { ax: -0.75 + t, ay: t + 2.094, az: 1.05 },
        { ax: 0.35 - t, ay: t + 4.188, az: -0.95 }
      ];
      for (let r = 0; r < rings; r += 1) {
        const cfg = configs[r];
        for (let i = 0; i < perRing; i += 1) {
          const a = (i / perRing) * 2 * Math.PI;
          const p = rot3D(Math.cos(a), Math.sin(a), 0, cfg.ax, cfg.ay, cfg.az);
          pts.push(p);
        }
      }
    }

    pts.sort(function (a, b) { return a.z - b.z; });
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      const depth = (p.z + 1) * 0.5;
      const persp = 0.82 + 0.18 * p.z;
      const px = c + p.x * R * persp;
      const py = c + p.y * R * persp;
      const dr = Math.max(0.45, size * dotScale * (0.55 + 0.55 * depth));
      const op = clamp01(minOp + (maxOp - minOp) * depth);
      out.push(
        '<circle cx="' + num(px) + '" cy="' + num(py) + '" r="' + num(dr) +
          '" fill="' + color + '" opacity="' + num(op) + '" stroke="none"/>'
      );
    }
  }

  const SCOPE_RE = /^[a-z0-9-]+$/i;

  function cleanScope(value) {
    if (typeof value !== 'string') return '';
    const v = value.trim();
    return SCOPE_RE.test(v) ? v.slice(0, 24) : '';
  }

  /**
   * workingSvg({ size, stroke, anim, color, trackColor, phase, scope })
   * Returns SVG markup for the selected working (indeterminate) animation.
   * `phase` is a 0..1 value for the current position within one animation cycle,
   * so the animation can be driven by the host clock instead of CSS keyframes
   * (used when the caller passes a phase — no <style> emitted in that case).
   * `scope` (optional alphanumeric id) disambiguates SVG `<defs>` ids when
   * multiple orb animations are mounted at the same size in one document.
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
    const scope = cleanScope(o.scope);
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
          '<style>@keyframes wt-march{from{stroke-dashoffset:0}to{stroke-dashoffset:' +
            num(-circ) + '}}.wt-march{animation:wt-march ' + INDETERMINATE_SECONDS +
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
          '<style>@keyframes wt-spin{from{stroke-dashoffset:0}to{stroke-dashoffset:' +
            num(-circ) + '}}.wt-spin{animation:wt-spin 1.2s steps(29) infinite}</style>'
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
          '<style>@keyframes wt-orbit{from{stroke-dashoffset:0}to{stroke-dashoffset:' +
            num(-circ) + '}}.wt-orbit{animation:wt-orbit 2.2s steps(53) infinite}</style>'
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
      const bounceAmp = Math.max(1.5, size * 0.14);
      [0, 1, 2].forEach(function (i) {
        var cls = !hasPhase ? ['wt-b1', 'wt-b2', 'wt-b3'][i] : '';
        var wave = hasPhase ? (Math.sin(phase * 2 * Math.PI - i * 2.094) * 0.5 + 0.5) : 0;
        var cy = hasPhase ? (midY + bounceAmp * 0.5 - bounceAmp * wave) : midY;
        out.push(
          '<circle class="' + cls + '" cx="' + num(size / 2 - spacing + i * spacing) +
            '" cy="' + num(cy) + '" r="' + num(dotR) + '" fill="' + dotC + '"' +
            (hasPhase ? ' opacity="' + num(0.45 + 0.55 * wave) + '"' : '') +
            ' stroke="none"/>'
        );
      });
    } else if (anim.indexOf('grid-') === 0) {
      renderGridAnim(out, anim, size, color, track, phase);
    } else if (anim.indexOf('orb-') === 0) {
      renderOrbAnim(out, anim, size, color, phase, scope);
    } else if (anim.indexOf('dots-') === 0) {
      renderDotsAnim(out, anim, size, color, phase);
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
          '<style>@keyframes wt-pulse{0%,100%{opacity:0.25}50%{opacity:1}}.wt-ptrack{animation:wt-pulse 2s ease-in-out infinite}</style>'
        );
      }
      const pulseMod = ((nowMs % 2000) + 2000) % 2000;
      const pulsePhase = hasPhase
        ? 0.25 + 0.75 * (1 - Math.cos((pulseMod / 2000) * 2 * Math.PI)) / 2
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
      const orbitPhase = hasPhase ? ((((nowMs % 4000) + 4000) % 4000) / 4000) : 0;
      if (animate && !hasPhase) {
        out.push(
          '<style>@keyframes wt-orbit{from{stroke-dashoffset:0}to{stroke-dashoffset:' +
            num(-circ) + '}}.wt-otrack{animation:wt-orbit 4s linear infinite}</style>'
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
          '<circle data-wt-arc="1" cx="' + cx + '" cy="' + cx + '" r="' + rr + '" fill="none" stroke="' + color +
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
    busy: 'Working',
    idle: 'Idle'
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
    if (kind === 'idle') {
      time = '';
    } else if (endsAt !== null) {
      time = formatClock(Math.max(0, endsAt - now));
    } else if (kind === 'busy') {
      time = formatClock(startedAt === null ? 0 : Math.max(0, now - startedAt));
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
    SEND_WORKING_ANIMS,
    IDLE_ANIMS,
    WAITING_ANIMS,
    DEFAULT_WORKING_ANIM,
    DEFAULT_SEND_WORKING_ANIM,
    DEFAULT_IDLE_ANIM,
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
  var VIDEO_ANIM_MS = 3200;
  var BAND_LABELS = ['100-75%', '75-50%', '50-25%', '25-0%'];

  /** Fallback swatch for `<input type="color">` when a slot holds a token. This is a
   *  control VALUE (the native picker requires a #rrggbb), never a style. */
  var PLACEHOLDER_HEX = '#808080';

  var HEX_RE = /^#[0-9a-f]{6}$/i;
  var PRESET_ORDER = ['solid', 'two', 'three', 'four'];
  var MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  var DEFAULT_TOKENS = ['accent', 'green', 'yellow', 'red'];
  var DEFAULT_SEND_WORKING_ANIMS = {
    'none': { label: 'None (off)' },
    'marching-ring': { label: 'Marching Ring' },
    'spinner': { label: 'Spinner' },
    'orbit': { label: 'Orbit' },
    'pulse-ring': { label: 'Pulse Ring' }
  };
  var SEND_RING_WORKING_SET = {
    'marching-ring': true,
    'spinner': true,
    'orbit': true,
    'pulse-ring': true
  };
  /** Accent palette swatches (from Hermes Appearance) plus white, stored as #rrggbb. */
  var ACCENT_COLORS = [
    { value: '#0302f1', label: 'blue' },
    { value: '#6d2cd8', label: 'purple' },
    { value: '#ae1950', label: 'pink' },
    { value: '#c21515', label: 'crimson' },
    { value: '#a14101', label: 'orange' },
    { value: '#f1f200', label: 'bright yellow' },
    { value: '#00f178', label: 'bright green' },
    { value: '#00f1f1', label: 'cyan' },
    { value: '#ffffff', label: 'white' }
  ];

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

    function safeColorValue(value) {
      var v = str(value).trim().toLowerCase();
      if (tokens().indexOf(v) !== -1) return v;
      if (HEX_RE.test(v)) return v;
      return 'accent';
    }

    function colorSelectInfo(value) {
      var raw = str(value).trim();
      var low = raw.toLowerCase();
      var isToken = tokens().indexOf(low) !== -1;
      var isNamedHex = false;
      for (var k = 0; k < ACCENT_COLORS.length; k += 1) {
        if (ACCENT_COLORS[k].value === low) { isNamedHex = true; break; }
      }
      var options = tokens().map(function (t) {
        return jsx('option', { key: 'o-' + t, value: t, children: t });
      }).concat(ACCENT_COLORS.map(function (c) {
        return jsx('option', { key: 'o-' + c.value, value: c.value, children: c.label });
      }));
      if (!isToken && !isNamedHex) {
        options = [jsx('option', { key: 'o-custom', value: '', children: 'custom' })].concat(options);
      }
      return {
        selectValue: isToken ? low : isNamedHex ? low : '',
        options: options
      };
    }

    /**
     * Allowlisted slot values (token name or #rrggbb) for handing to a child
     * component: raw settings strings never ride along in element props.
     */
    function safeSlotValues(values) {
      var list = Array.isArray(values) ? values : [];
      return [0, 1, 2, 3].map(function (i) {
        return safeColorValue(list[i]);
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

    function prefersReducedMotion() {
      try {
        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
          return !!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        }
      } catch (e) { /* ignore */ }
      return false;
    }

    function ringMarkup(size, stroke, fraction, color, animate, anim, isWaiting, scope) {
      if (typeof CORE.ringSvg !== 'function') return '';
      try {
        var indeterminate = fraction === null || fraction === undefined;
        var reduced = prefersReducedMotion();
        var allowAnim = animate !== false && !reduced;
        // When an animation is specified, dispatch to the matching SVG generator.
        if (indeterminate && typeof anim === 'string' && anim !== 'marching-ring' && typeof CORE.workingSvg === 'function') {
          var isVideoAnim = anim.indexOf('grid-') === 0 || anim.indexOf('orb-') === 0 || anim.indexOf('dots-') === 0;
          var cycleMs = isVideoAnim ? VIDEO_ANIM_MS : MARCH_MS;
          var out = CORE.workingSvg({
            size: size,
            stroke: stroke,
            anim: anim,
            color: color,
            animate: allowAnim,
            phase: allowAnim ? (Date.now() % cycleMs) / cycleMs : 0,
            scope: scope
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
            animate: allowAnim,
            // Phase-drive the track animation (pulse / orbit) from the clock so
            // the 100ms repaint advances it instead of restarting a keyframe.
            nowMs: allowAnim ? Date.now() : null
          });
          return safeSvg(out);
        }
        var out = CORE.ringSvg({
          size: size,
          stroke: stroke,
          fraction: indeterminate ? null : clamp01(fraction),
          color: color,
          animate: indeterminate ? false : allowAnim,
          phase: indeterminate ? (allowAnim ? (Date.now() % MARCH_MS) / MARCH_MS : 0) : undefined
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
        if (name === 'custom') {
          var customPatch = {};
          customPatch[presetField] = 'custom';
          patch(customPatch);
          return;
        }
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

      function setSlotField(index, value, slotsField, sourceSlots, presetField) {
        var nextSlots = sourceSlots.slice();
        nextSlots[index] = str(value) || 'accent';
        var extra = {};
        extra[slotsField] = nextSlots;
        if (presetField) extra[presetField] = 'custom';
        patch(extra);
      }

      function setSlot(index, value) {
        setSlotField(index, value, 'slots', slots, 'preset');
      }

      function setSendSlot(index, value) {
        setSlotField(index, value, 'sendSlots', sendSlots, 'sendPreset');
      }

      /* ---- switches ---- */
      function switchRow(id, label, hint, defaultOn) {
        var on = settings[id] !== undefined ? !!settings[id] : (defaultOn !== false);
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

      function sideRow(id, label, hint, dataAttr, sides) {
        var opts = Array.isArray(sides) && sides.length ? sides : ['left', 'right'];
        var raw = str(settings[id]);
        var cur = opts.indexOf(raw) !== -1 ? raw : 'right';
        var buttons = opts.map(function (side) {
          var active = cur === side;
          var btnProps = {
            key: side,
            type: 'button',
            'aria-pressed': !!active,
            onClick: function () {
              var p = {};
              p[id] = side;
              patch(p);
            },
            style: buttonStyle(active),
            children: side === 'left' ? 'Left' : side === 'center' ? 'Center' : 'Right'
          };
          btnProps[dataAttr] = side;
          return jsx('button', btnProps);
        });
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
            jsx('div', {
              key: 'group',
              role: 'group',
              'aria-label': label,
              style: { display: 'flex', gap: '6px', flex: '0 0 auto' },
              children: buttons
            })
          ]
        });
      }

      var animSizeVal = isNum(Number(settings.chipAnimSize)) && Number(settings.chipAnimSize) >= 12
        ? Math.min(Math.max(Math.round(Number(settings.chipAnimSize)), 12), 48)
        : 18;

      var animSizeRow = jsx('div', {
        key: 'chipAnimSize',
        'data-wt-row': 'chipAnimSize',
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
                children: 'Animation size'
              }),
              jsx('span', {
                key: 'h',
                style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                children: 'Diameter of the animation inside the chip (12–48px)'
              })
            ]
          }),
          jsx('div', {
            key: 'ctrl',
            style: { display: 'flex', alignItems: 'center', gap: '8px', flex: '0 0 auto' },
            children: [
              jsx('input', {
                key: 'range',
                type: 'range',
                min: 12,
                max: 48,
                step: 2,
                value: animSizeVal,
                'aria-label': 'Chip animation size in pixels',
                'data-wt-chip-anim-size': true,
                onChange: function (ev) {
                  var raw = Number(ev && ev.target ? ev.target.value : animSizeVal);
                  var clamped = isNum(raw) ? Math.min(Math.max(Math.round(raw), 12), 48) : 18;
                  patch({ chipAnimSize: clamped });
                },
                style: { width: '96px', cursor: 'pointer' }
              }),
              jsx('span', {
                key: 'val',
                'data-wt-chip-anim-size-value': true,
                style: {
                  fontFamily: MONO,
                  fontSize: '11px',
                  color: 'var(--ui-text-secondary)',
                  minWidth: '30px',
                  textAlign: 'right'
                },
                children: String(animSizeVal) + 'px'
              })
            ]
          })
        ]
      });

      /* ---- preset row ---- */
      function presetButtonsFor(activePreset, dataAttr, pick) {
        var list = names.concat(['custom']);
        return list.map(function (name) {
          var p = presets()[name] || {};
          var label = name === 'custom'
            ? 'Custom'
            : (str(p.label) || (name.charAt(0).toUpperCase() + name.slice(1)));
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
          var selInfo = colorSelectInfo(value);
          var selectProps = {
            key: 'select',
            'aria-label': ariaPrefix + (i + 1) + ' token (' + BAND_LABELS[i] + ')',
            value: selInfo.selectValue,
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
            children: selInfo.options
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

      function runWorkingTest() {
        var sources = [
          props && props.previewWorking,
          props && props.onTestWorking,
          settings && settings.onTestWorking
        ];
        for (var k = 0; k < sources.length; k += 1) {
          if (typeof sources[k] === 'function') { sources[k](15); return; }
        }
      }

      /* ---- animation section (built outside return so var/function is valid) ---- */
      var animSection = null;
      var coreAnims = typeof CORE !== 'undefined' ? CORE : {};
      var workingOpts = coreAnims.WORKING_ANIMS;
      var sendWorkingOpts = coreAnims.SEND_WORKING_ANIMS && typeof coreAnims.SEND_WORKING_ANIMS === 'object'
        ? coreAnims.SEND_WORKING_ANIMS
        : DEFAULT_SEND_WORKING_ANIMS;
      var idleOpts = coreAnims.IDLE_ANIMS || (workingOpts && typeof workingOpts === 'object'
        ? Object.assign({ none: { label: 'None (off)' } }, workingOpts)
        : null);
      var waitingOpts = coreAnims.WAITING_ANIMS;
      var defaultWorking = coreAnims.DEFAULT_WORKING_ANIM || 'marching-ring';
      var defaultSendWorking = coreAnims.DEFAULT_SEND_WORKING_ANIM || 'none';
      var defaultIdle = coreAnims.DEFAULT_IDLE_ANIM || 'none';
      var defaultWaiting = coreAnims.DEFAULT_WAITING_ANIM || 'fade-ring';
      var currentSendWorkingAnim = animName(sendWorkingOpts, settings.sendWorkingAnim, defaultSendWorking);
      var safeWorkingColor = safeColorValue(settings.workingColor);
      var safeIdleColor = safeColorValue(settings.idleColor);
      var hasAnims = workingOpts && typeof workingOpts === 'object' && Object.keys(workingOpts).length > 0;
      if (hasAnims) {
        function colorOverlayRow(field, label, currentVal, tokenAttr, hexAttr, dimmed) {
          var value = safeColorValue(currentVal);
          var isHex = HEX_RE.test(value);
          var selInfo = colorSelectInfo(value);
          var selProps = {
            key: 'select',
            'aria-label': label + ' colour token',
            value: selInfo.selectValue,
            onChange: function (ev) {
              var next = ev && ev.target ? ev.target.value : '';
              var p = {};
              p[field] = next || PLACEHOLDER_HEX;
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
            children: selInfo.options
          };
          selProps[tokenAttr] = true;
          var hexProps = {
            key: 'hex',
            type: 'color',
            'aria-label': label + ' custom hex colour',
            value: isHex ? value.toLowerCase() : PLACEHOLDER_HEX,
            onChange: function (ev) {
              var next = ev && ev.target ? ev.target.value : '';
              var p = {};
              p[field] = HEX_RE.test(str(next)) ? str(next).toLowerCase() : PLACEHOLDER_HEX;
              patch(p);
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
          hexProps[hexAttr] = true;
          return jsx('div', {
            key: field,
            'data-wt-anim-color': field,
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              paddingLeft: '12px',
              minWidth: 0,
              opacity: dimmed ? 0.45 : 1
            },
            children: [
              jsx('span', {
                key: 'l',
                style: { fontSize: '11px', color: 'var(--ui-text-tertiary)', whiteSpace: 'nowrap' },
                children: 'Colour overlay'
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
              jsx('select', selProps),
              jsx('input', hexProps)
            ]
          });
        }

        function animSelect(key, label, options, currentVal, fallback, kind, overlayColor) {
          var cur = animName(options, currentVal, fallback);
          var optEls = Object.keys(options).map(function (k) {
            var lbl = (options[k] && options[k].label) || k;
            return jsx('option', { key: k, value: k, children: lbl });
          });
          var previewProps = {
            key: 'preview',
            kind: kind,
            anim: cur,
            slots: safeSlots,
            paused: kind === 'idle' && cur === 'none'
          };
          if (overlayColor) previewProps.color = overlayColor;
          return jsx('div', {
            key: key,
            'data-wt-anim-selector': key,
            style: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 },
            children: [
              jsx('span', {
                key: 'l',
                style: { fontSize: '12px', color: 'var(--ui-text-secondary)', whiteSpace: 'nowrap', minWidth: '52px' },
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
              jsx(AnimPreview, previewProps)
            ]
          });
        }
        var currentIdleAnim = animName(idleOpts, settings.idleAnim, defaultIdle);
        animSection = jsx('div', {
          key: 'anims',
          style: { display: 'flex', flexDirection: 'column', gap: '8px' },
          children: [
            jsx('span', {
              key: 'h',
              style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
              children: 'Animations'
            }),
            animSelect('workingAnim', 'Working', workingOpts, settings.workingAnim, defaultWorking, 'working', safeWorkingColor),
            colorOverlayRow('workingColor', 'Working animation', safeWorkingColor, 'data-wt-working-color-token', 'data-wt-working-color-hex', false),
            animSelect('idleAnim', 'Idle', idleOpts, settings.idleAnim, defaultIdle, 'idle', safeIdleColor),
            colorOverlayRow('idleColor', 'Idle animation', safeIdleColor, 'data-wt-idle-color-token', 'data-wt-idle-color-hex', currentIdleAnim === 'none'),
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
                key: 'send-working-anim',
                'data-wt-send-working-row': true,
                style: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 },
                children: [
                  jsx('div', {
                    key: 'row',
                    style: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 },
                    children: [
                      jsx('span', {
                        key: 'l',
                        style: { fontSize: '12px', color: 'var(--ui-text-secondary)', whiteSpace: 'nowrap', minWidth: '52px' },
                        children: 'Working ring'
                      }),
                      jsx('select', {
                        key: 's',
                        value: currentSendWorkingAnim,
                        'aria-label': 'Ring around send working animation',
                        'data-wt-send-working-anim': true,
                        onChange: function (ev) {
                          var nv = ev && ev.target ? ev.target.value : currentSendWorkingAnim;
                          patch({ sendWorkingAnim: animName(sendWorkingOpts, nv, currentSendWorkingAnim) });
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
                        children: Object.keys(sendWorkingOpts).map(function (k) {
                          var lbl = (sendWorkingOpts[k] && sendWorkingOpts[k].label) || k;
                          return jsx('option', { key: k, value: k, children: lbl });
                        })
                      }),
                      jsx(AnimPreview, {
                        key: 'preview',
                        kind: 'send-working',
                        anim: currentSendWorkingAnim,
                        slots: safeSendSlots,
                        color: safeWorkingColor,
                        paused: !sendEnabled || currentSendWorkingAnim === 'none'
                      })
                    ]
                  }),
                  jsx('span', {
                    key: 'h',
                    style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                    children: 'Optional ring animation around the send button while working (off by default; idle never draws on the send button)'
                  })
                ]
              }),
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
                            waitingAnim: waitingPreviewAnim,
                            paused: !sendEnabled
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
          jsx('div', {
            key: 'switches',
            style: { display: 'flex', flexDirection: 'column', gap: '10px' },
            children: [
              switchRow('sendRing', 'Ring around send', 'Ring drawn on the send button'),
              sendRingSection,
              switchRow('chatChip', 'Chat chip', 'Chip above the composer'),
              props && props.previewModel
                ? jsx(ChatChip, { key: 'active-chip', model: props.previewModel, scope: 'settings-chip' })
                : null,
              jsx('div', {
                key: 'test-actions',
                'data-wt-test-actions': true,
                style: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
                children: [
                  jsx('button', {
                    key: 'test',
                    type: 'button',
                    'data-wt-test': '15s',
                    onClick: function () { runTest(); },
                    style: Object.assign({}, buttonStyle(false), { flex: '1 1 0' }),
                    children: 'Test 15s wait'
                  }),
                  jsx('button', {
                    key: 'test-working',
                    type: 'button',
                    'data-wt-test-working': '15s',
                    onClick: function () { runWorkingTest(); },
                    style: Object.assign({}, buttonStyle(false), { flex: '1 1 0' }),
                    children: 'Test 15s working'
                  })
                ]
              }),
              sideRow('chipAnimSide', 'Animation position', 'Left replaces the status dot; center or right places it in the chip', 'data-wt-chip-anim-side', ['left', 'center', 'right']),
              animSizeRow,
              sideRow('chipTimerSide', 'Timer position', 'Left sits right after the status; right sits at the end', 'data-wt-chip-timer-side'),
              switchRow('showWaitingTimer', 'Waiting timer', 'Show countdown/elapsed timer while waiting', true),
              switchRow('showWorkingTimer', 'Working timer', 'Show elapsed timer while working', true),
              switchRow('showIdleTimer', 'Idle timer', 'Show elapsed timer while idle', false),
              jsx('div', {
                key: 'chip-elements',
                'data-wt-chip-elements': true,
                style: { display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '2px' },
                children: [
                  jsx('span', {
                    key: 'h',
                    style: { fontSize: '11px', color: 'var(--ui-text-tertiary)' },
                    children: 'Chip elements'
                  }),
                  switchRow('showChipDot', 'Status dot', 'Coloured dot at the start of the chip', true),
                  switchRow('showChipStatus', 'Status text', 'Status label (Waiting on you / Working / Idle)', true),
                  switchRow('showChipDetail', 'Prompt detail', 'Reason or prompt text when provided', true),
                  switchRow('showChipAnim', 'Chip animation', 'Animated ring or loading indicator in the chip', true),
                  switchRow('showChipDismiss', 'Dismiss button', 'Close button (×) on the right side of the chip', true)
                ]
              }),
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
      var effectiveDetail = info.detail;
      // Pass the animation preset to ringMarkup so custom loading animations
      // (spinner, orbit, pulse-ring, video indicators, etc.) can replace the
      // default ring SVG. idleAnim applies when idle; workingAnim when
      // indeterminate (busy/thinking); waitingAnim when determinate (countdown).
      var isIdle = model.kind === 'idle';
      var isWorking = model.kind === 'busy';
      var chipAnim = isIdle
        ? (model.idleAnim || 'none')
        : isWorking
          ? (model.workingAnim || 'marching-ring')
          : info.fraction === null
            ? 'marching-ring'
            : (model.waitingAnim || 'fade-ring');
      if (isIdle && chipAnim === 'none') return null;
      var chipColor = isIdle
        ? (model.idleColor || modelColor(model, 1))
        : isWorking
          ? (model.workingColor || modelColor(model, 1))
          : modelColor(model, info.fraction === null ? 1 : info.fraction);
      var animSize = isNum(Number(model.chipAnimSize)) && Number(model.chipAnimSize) >= 12
        ? Math.min(Math.max(Math.round(Number(model.chipAnimSize)), 12), 48)
        : 18;
      var animStroke = Math.max(1.5, Math.round((animSize / 9) * 10) / 10);
      var chipScope = str(props && props.scope) || 'chip';
      var svg = ringMarkup(
        animSize,
        animStroke,
        info.fraction,
        chipColor,
        true,
        chipAnim,
        !isIdle && !isWorking && info.fraction !== null,
        chipScope
      );

      var animSide = model.chipAnimSide === 'left' || model.chipAnimSide === 'center' ? model.chipAnimSide : 'right';
      var timerSide = model.chipTimerSide === 'left' ? 'left' : 'right';
      var showTimer = isIdle
        ? (model.showIdleTimer === true && !!info.time)
        : isWorking
          ? (model.showWorkingTimer !== false && !!info.time)
          : (model.showWaitingTimer !== false && !!info.time);

      var showDot = model.showChipDot !== false;
      var showStatus = model.showChipStatus !== false;
      var showDetail = model.showChipDetail !== false;
      var showAnim = model.showChipAnim !== false;
      var showDismiss = model.showChipDismiss !== false;

      var ringEl = showAnim
        ? jsx('span', {
            key: 'ring',
            'data-wt-ring': true,
            'aria-hidden': true,
            style: {
              flex: '0 0 auto',
              width: animSize + 'px',
              height: animSize + 'px',
              display: 'inline-block',
              color: resolve(chipColor)
            },
            dangerouslySetInnerHTML: { __html: svg }
          })
        : null;

      var toneEl = showDot
        ? jsx('span', {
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
          })
        : null;

      var timeEl = showTimer
        ? jsx('span', {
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
          })
        : null;

      var children = [];
      // When animation is on the left (and visible), it replaces the status dot on the far left.
      if (animSide === 'left' && ringEl) {
        children.push(ringEl);
      } else if (toneEl) {
        children.push(toneEl);
      }
      if (showStatus) {
        children.push(jsx('span', {
          key: 'title',
          style: {
            flex: '0 0 auto',
            fontWeight: 600,
            whiteSpace: 'nowrap',
            color: 'var(--ui-text-primary)'
          },
          children: info.title
        }));
      }

      // When timer is on the left, it sits right after the status title.
      if (timeEl && timerSide === 'left') {
        children.push(timeEl);
      }

      var visibleDetail = showDetail ? effectiveDetail : '';
      if (animSide === 'center' && ringEl) {
        if (visibleDetail) {
          children.push(jsx('span', {
            key: 'detail',
            'data-wt-detail': true,
            title: visibleDetail,
            style: {
              flex: '0 1 auto',
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              color: 'var(--ui-text-secondary)'
            },
            children: visibleDetail
          }));
        }
        children.push(jsx('span', { key: 'spacer-left', style: { flex: '1 1 0', minWidth: 0 } }));
        children.push(ringEl);
        children.push(jsx('span', { key: 'spacer-right', style: { flex: '1 1 0', minWidth: 0 } }));
      } else if (visibleDetail) {
        children.push(jsx('span', {
          key: 'detail',
          'data-wt-detail': true,
          title: visibleDetail,
          style: {
            flex: '1 1 auto',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            color: 'var(--ui-text-secondary)'
          },
          children: visibleDetail
        }));
      } else {
        children.push(jsx('span', { key: 'spacer', style: { flex: '1 1 auto', minWidth: 0 } }));
      }

      if (timeEl && timerSide === 'right') {
        children.push(timeEl);
      }

      if (animSide === 'right' && ringEl) {
        children.push(ringEl);
      }

      if (showDismiss) {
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
      }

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
      var initialHtmlRef = useRef(null);
      liveRef.current = { slots: slots, waitingAnim: waitingAnim };
      if (!initialHtmlRef.current) {
        initialHtmlRef.current = {
          __html: ringMarkup(48, 6, 0.62, rawColorFor(slots, 0.62), false, waitingAnim, true)
        };
      }

      function frame(live) {
        var l = live || {};
        var useSlots = l.slots || slots;
        var frac = 1 - ((Date.now() % PREVIEW_LOOP_MS) / PREVIEW_LOOP_MS);
        var col = rawColorFor(useSlots, frac);
        var svg = ringMarkup(
          48,
          6,
          frac,
          col,
          true,
          l.waitingAnim || waitingAnim,
          true
        );
        // Safe: svg comes only from CORE.ringSvg / waitingSvg (colour,
        // geometry and animation validated) via safeSvg, never from raw
        // settings strings — see SendRing.
        return { svg: svg, color: resolve(col) };
      }

      useEffect(function () {
        if (typeof document === 'undefined') return undefined;
        var alive = true;
        var lastSvg = '';
        function tick() {
          if (!alive) return;
          var el = ref.current;
          if (!el) return;
          var next = frame(liveRef.current);
          if (el.style) el.style.color = next.color;
          if (next.svg && next.svg !== lastSvg) { el.innerHTML = next.svg; lastSvg = next.svg; }
        }
        tick();
        var timer = setInterval(tick, 100);
        return function () { alive = false; clearInterval(timer); };
      }, []);

      return jsx('span', {
        ref: ref,
        'data-wt-ring': true,
        'aria-hidden': true,
        style: {
          flex: '0 0 auto',
          width: '48px',
          height: '48px',
          display: 'inline-block',
          color: resolve(rawColorFor(slots, 0.62))
        },
        dangerouslySetInnerHTML: initialHtmlRef.current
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
      var rawKind = str(props && props.kind);
      var kind = rawKind === 'waiting'
        ? 'waiting'
        : rawKind === 'idle'
          ? 'idle'
          : rawKind === 'send-working'
            ? 'send-working'
            : 'working';
      var anim = str(props && props.anim);
      var slots = safeSlotValues(props && props.slots);
      var explicitColor = props && props.color ? safeColorValue(props.color) : '';
      var paused = !!(props && props.paused);
      var ref = useRef(null);
      var liveRef = useRef(null);
      var initialHtmlRef = useRef(null);
      liveRef.current = { kind: kind, anim: anim, slots: slots, color: explicitColor };

      function frame(live) {
        var l = live || {};
        var useSlots = l.slots || slots;
        var useAnim = l.anim || anim;
        if ((l.kind === 'idle' || l.kind === 'send-working') && useAnim === 'none') {
          return { svg: '', color: '' };
        }
        if (l.kind === 'waiting') {
          var frac = 1 - ((Date.now() % ANIM_PREVIEW_MS) / ANIM_PREVIEW_MS);
          var wCol = rawColorFor(useSlots, frac);
          return {
            svg: ringMarkup(
              ANIM_PREVIEW_SIZE,
              ANIM_PREVIEW_STROKE,
              frac,
              wCol,
              true,
              useAnim,
              true
            ),
            color: resolve(wCol)
          };
        }
        var indCol = l.color || rawColorFor(useSlots, 1);
        return {
          svg: ringMarkup(
            ANIM_PREVIEW_SIZE,
            ANIM_PREVIEW_STROKE,
            null,
            indCol,
            true,
            useAnim,
            false,
            'prev-' + l.kind
          ),
          color: resolve(indCol)
        };
      }

      if (!initialHtmlRef.current) {
        initialHtmlRef.current = { __html: frame(liveRef.current).svg };
      }

      useEffect(function () {
        if (typeof document === 'undefined') return undefined;
        var elNow = ref.current;
        if (paused) {
          if (elNow) {
            var emptyFrame = frame(liveRef.current);
            elNow.innerHTML = emptyFrame.svg;
          }
          return undefined;
        }
        var alive = true;
        var lastSvg = null;
        function tick() {
          if (!alive) return;
          var el = ref.current;
          if (!el) return;
          var next = frame(liveRef.current);
          if (el.style && next.color) el.style.color = next.color;
          if (next.svg !== lastSvg) { el.innerHTML = next.svg; lastSvg = next.svg; }
        }
        tick();
        var timer = setInterval(tick, 100);
        return function () { alive = false; clearInterval(timer); };
      }, [paused]);

      var label = kind === 'waiting'
        ? 'Waiting'
        : kind === 'idle'
          ? 'Idle'
          : kind === 'send-working'
            ? 'Working ring'
            : 'Working';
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
          display: 'inline-block',
          color: resolve(explicitColor || rawColorFor(slots, 1))
        },
        dangerouslySetInnerHTML: initialHtmlRef.current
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
      var paused = !!(props && props.paused);
      var ringRef = useRef(null);
      var liveRef = useRef(null);
      var initialHtmlRef = useRef(null);
      liveRef.current = { slots: slots, waitingAnim: waitingAnim };

      function frame(live) {
        var l = live || {};
        var useSlots = l.slots || slots;
        var frac = 1 - ((Date.now() % PREVIEW_LOOP_MS) / PREVIEW_LOOP_MS);
        var col = rawColorFor(useSlots, frac);
        return {
          svg: ringMarkup(
            SEND_PREVIEW_SIZE,
            SEND_PREVIEW_STROKE,
            frac,
            col,
            true,
            l.waitingAnim || waitingAnim,
            true
          ),
          color: resolve(col)
        };
      }

      if (!initialHtmlRef.current) {
        initialHtmlRef.current = { __html: frame(liveRef.current).svg };
      }

      useEffect(function () {
        if (typeof document === 'undefined' || paused) return undefined;
        var alive = true;
        var lastSvg = '';
        function tick() {
          if (!alive) return;
          var el = ringRef.current;
          if (!el) return;
          var next = frame(liveRef.current);
          if (el.style) el.style.color = next.color;
          if (next.svg && next.svg !== lastSvg) { el.innerHTML = next.svg; lastSvg = next.svg; }
        }
        tick();
        var timer = setInterval(tick, 100);
        return function () { alive = false; clearInterval(timer); };
      }, [paused]);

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
              pointerEvents: 'none',
              color: resolve(rawColorFor(slots, 1))
            },
            dangerouslySetInnerHTML: initialHtmlRef.current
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
      var isIdle = !!(model && model.kind === 'idle');
      var isWorking = !!(model && model.kind === 'busy');
      var rawSendWorking = str(model && model.sendWorkingAnim);
      var sendWorkingAnim = Object.prototype.hasOwnProperty.call(SEND_RING_WORKING_SET, rawSendWorking)
        ? rawSendWorking
        : 'none';
      // Never overlay the send button while idle. While working, only draw when
      // a hollow working ring animation is explicitly chosen under Ring around
      // send. Waiting states keep the countdown ring (or marching-ring when an
      // approval/clarify wait has no finite deadline).
      var sendAnim = isIdle
        ? 'none'
        : isWorking
          ? sendWorkingAnim
          : fraction === null
            ? 'marching-ring'
            : ((model && model.waitingAnim) || 'fade-ring');
      var sendCol = isWorking
        ? ((model && model.workingColor) || sendColorFor(model, 1))
        : sendColorFor(model, fraction === null ? 1 : fraction);
      var shouldRender = !!model && !isIdle && !(isWorking && sendAnim === 'none');
      liveRef.current = {
        fraction: fraction,
        color: sendCol,
        animate: true,
        anim: sendAnim,
        isIdle: isIdle,
        isWorking: isWorking,
        hidden: !shouldRender
      };

      var active = shouldRender && typeof document !== 'undefined';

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
            // Classic / non-empty Portal submit button first; on Portal UI the
            // primary circle is type="button" while busy (.portal-composer-stop)
            // or when the input is empty (.portal-composer-talk).
            btn = a.parentElement.querySelector('button[type="submit"]') ||
              a.parentElement.querySelector(
                'button.portal-composer-send, button.portal-composer-stop, button.portal-composer-talk'
              );
          } catch (e) {
            btn = null;
          }
          return btn || null;
        }

        var lastSvg = '';

        function hide() {
          var o = overlayRef.current;
          lastSvg = '';
          if (!o) return;
          o.style.opacity = '0';
          o.style.width = '0px';
          o.style.height = '0px';
          if (o.innerHTML) o.innerHTML = '';
        }

        function paint(btn) {
          var o = overlayRef.current;
          if (!o) return;
          var a = anchorRef.current;
          var rect = btn.getBoundingClientRect ? btn.getBoundingClientRect() : null;
          var arect = a && a.getBoundingClientRect ? a.getBoundingClientRect() : null;
          if (!rect || !arect || (!rect.width && !rect.height)) { hide(); return; }
          var live = liveRef.current || { fraction: null, color: 'var(--ui-accent)', animate: true, anim: 'none', isIdle: false, isWorking: false, hidden: true };
          if (live.hidden || live.isIdle || (live.isWorking && live.anim === 'none')) { hide(); return; }
          var size = Math.max(8, Math.round(rect.height) + 6);
          var svg = ringMarkup(size, 3, live.fraction, live.color, true, live.anim, !live.isIdle && !live.isWorking && live.fraction !== null, 'send');
          if (!svg) { hide(); return; }
          // Safe: `svg` comes from CORE.ringSvg, which validates colour/geometry via
          // resolveColor, and safeSvg() additionally refuses <script>/on*/javascript:.
          // Compare against what WE last wrote, not o.innerHTML: the browser
          // normalises markup, so that comparison is never equal and every tick
          // rewrote the SVG, restarting the march animation 10x a second.
          o.style.color = resolve(live.color);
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
            ro.observe(anchor.parentElement || anchor);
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

      if (!shouldRender) return null;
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
      '[data-wt-ring] .wt-spin,[data-wt-ring-overlay] .wt-spin,[data-wt-anim-preview] .wt-spin{animation:wt-spin 1.2s steps(29) infinite;transform-origin:50% 50%}',
      '[data-wt-ring] .wt-orbit,[data-wt-ring-overlay] .wt-orbit,[data-wt-anim-preview] .wt-orbit{animation:wt-orbit 2.2s steps(53) infinite;transform-origin:50% 50%}',
      '[data-wt-ring] .wt-pulse,[data-wt-ring-overlay] .wt-pulse,[data-wt-anim-preview] .wt-pulse{animation:wt-pulse 1.5s ease-in-out infinite}',
      '[data-wt-ring] .wt-b1,[data-wt-anim-preview] .wt-b1{animation:wt-bounce1 0.6s ease-in-out infinite}',
      '[data-wt-ring] .wt-b2,[data-wt-anim-preview] .wt-b2{animation:wt-bounce2 0.6s ease-in-out infinite 0.15s}',
      '[data-wt-ring] .wt-b3,[data-wt-anim-preview] .wt-b3{animation:wt-bounce3 0.6s ease-in-out infinite 0.3s}',
      '[data-wt-ring] .wt-ptrack,[data-wt-ring-overlay] .wt-ptrack,[data-wt-anim-preview] .wt-ptrack,[data-wt-send-ring-layer] .wt-ptrack{animation:wt-pulse 2s ease-in-out infinite}',
      '[data-wt-ring] .wt-otrack,[data-wt-ring-overlay] .wt-otrack,[data-wt-anim-preview] .wt-otrack,[data-wt-send-ring-layer] .wt-otrack{animation:wt-orbit 4s linear infinite;transform-origin:50% 50%}',
      '[data-wt-ring] svg,',
      '[data-wt-ring-overlay] svg{display:block;overflow:visible}',
      '[data-wt-ring],',
      '[data-wt-ring-overlay],',
      '[data-wt-anim-preview="waiting"],',
      '[data-wt-send-ring-layer]{transition:color 600ms ease}',
      '[data-wt-ring] circle[data-wt-arc="1"],',
      '[data-wt-ring-overlay] circle[data-wt-arc="1"],',
      '[data-wt-anim-preview="waiting"] circle[data-wt-arc="1"],',
      '[data-wt-send-ring-layer] circle[data-wt-arc="1"]{stroke:currentColor}',
      '[data-wt-ring] circle,',
      '[data-wt-ring-overlay] circle{transition: stroke 600ms ease}',
      '[data-wt-chip] [data-wt-dismiss]:hover{color:var(--ui-text-primary)}',
      '@media (prefers-reduced-motion: reduce){',
      '  [data-wt-ring],',
      '  [data-wt-ring-overlay],',
      '  [data-wt-anim-preview="waiting"],',
      '  [data-wt-send-ring-layer],',
      '  [data-wt-ring] circle,',
      '  [data-wt-ring-overlay] circle{transition:none!important}',
      '  [data-wt-ring] .wt-ring-march,[data-wt-ring-overlay] .wt-ring-march,[data-wt-anim-preview] .wt-ring-march,',
      '  [data-wt-ring] .wt-march,[data-wt-ring-overlay] .wt-march,[data-wt-anim-preview] .wt-march,',
      '  [data-wt-ring] .wt-spin,[data-wt-ring-overlay] .wt-spin,[data-wt-anim-preview] .wt-spin,',
      '  [data-wt-ring] .wt-orbit,[data-wt-ring-overlay] .wt-orbit,[data-wt-anim-preview] .wt-orbit,',
      '  [data-wt-ring] .wt-pulse,[data-wt-ring-overlay] .wt-pulse,[data-wt-anim-preview] .wt-pulse,',
      '  [data-wt-ring] .wt-b1,[data-wt-anim-preview] .wt-b1,',
      '  [data-wt-ring] .wt-b2,[data-wt-anim-preview] .wt-b2,',
      '  [data-wt-ring] .wt-b3,[data-wt-anim-preview] .wt-b3,',
      '  [data-wt-ring] .wt-ptrack,[data-wt-ring-overlay] .wt-ptrack,[data-wt-anim-preview] .wt-ptrack,[data-wt-send-ring-layer] .wt-ptrack,',
      '  [data-wt-ring] .wt-otrack,[data-wt-ring-overlay] .wt-otrack,[data-wt-anim-preview] .wt-otrack,[data-wt-send-ring-layer] .wt-otrack{animation:none!important}',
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
