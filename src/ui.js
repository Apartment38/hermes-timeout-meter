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

export default WT_UI;