// Harness stub for '@hermes/plugin-sdk'. Mirrors only the surface the bundle
// imports plus the helpers the plugin uses through deps.

export function atom(initial) {
  let value = initial;
  const subs = new Set();
  return {
    get: () => value,
    set: (next) => {
      value = next;
      for (const fn of Array.from(subs)) fn(value);
    },
    subscribe: (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    update: (fn) => {
      value = fn(value);
      for (const s of Array.from(subs)) s(value);
    },
  };
}

export function useValue(a) {
  if (!a) return undefined;
  if (typeof a.get === 'function') return a.get();
  if (typeof a.read === 'function') return a.read();
  return a;
}

export function computed(fn) {
  const derived = { get: () => fn() };
  return derived;
}

export const PALETTE_AREA = 'palette';

export const COMPOSER_AREAS = {
  top: 'composer.top',
  actions: 'composer.actions',
};

export function jsx(type, props, key) {
  const p = props || {};
  return { type, props: p, key: key === undefined ? null : key };
}

export const Fragment = Symbol.for('react.fragment');

// The bundle imports `host` from the SDK for gateway RPC and the focused-session
// atom. Tests set `__wtFocused` / `__wtFocusSubs` / `__wtRequest` before importing.
export const host = {
  state: {
    focusedSessionId: {
      get: () => globalThis.__wtFocused ?? null,
      subscribe: (fn) => {
        if (!globalThis.__wtFocusSubs) globalThis.__wtFocusSubs = new Set();
        globalThis.__wtFocusSubs.add(fn);
        return () => globalThis.__wtFocusSubs && globalThis.__wtFocusSubs.delete(fn);
      },
    },
  },
  request: (method, params) => (globalThis.__wtRequest ? globalThis.__wtRequest(method, params) : Promise.resolve({})),
  onEvent: () => () => {},
};

export default { atom, useValue, computed, PALETTE_AREA, COMPOSER_AREAS, jsx, Fragment, host };
