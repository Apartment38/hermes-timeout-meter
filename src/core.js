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

export default WT_CORE;
