#!/usr/bin/env node
// Concatenate src/core.js + src/ui.js + src/host.js into one ESM file.
//
// The bundle may import ONLY '@hermes/plugin-sdk', 'react', and 'react/jsx-runtime',
// so the fixed header below is the only place import statements are allowed to appear.
//
// Usage:
//   node build.mjs                 -> desktop/plugin.js (fails if any src file is missing)
//                                     The catalog layout requires desktop/plugin.js beside plugin.yaml.
//   node build.mjs --fixtures      -> harness/.build/plugin.js, filling missing
//                                     src/core.js|ui.js from harness/fixtures-src/
//   node build.mjs --out <path>    -> explicit output path
//
// Exit code is non-zero (and the reason is printed to stderr) when a source file is
// missing, when a source file no longer ends in `export default NAME;`, or when any
// import/export statement survives stripping.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC_DIR = join(HERE, 'src');
const FIXTURE_DIR = join(HERE, 'harness', 'fixtures-src');

const argv = process.argv.slice(2);
const hasFlag = (name) => argv.includes(name);
const optValue = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};

const useFixtures = hasFlag('--fixtures');
const outPath = resolve(HERE, optValue('--out', useFixtures ? 'harness/.build/plugin.js' : 'desktop/plugin.js'));

const HEADER = [
  '// hermes-timeout-meter — generated bundle. Do not edit; edit src/ and run build.mjs.',
  "import { atom, useValue, PALETTE_AREA, COMPOSER_AREAS, host } from '@hermes/plugin-sdk';",
  "import { useRef, useEffect } from 'react';",
  "import { jsx } from 'react/jsx-runtime';",
  '',
].join('\n');

const FOOTER = `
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
`;

const SOURCES = [
  { key: 'CORE', label: 'src/core.js', path: join(SRC_DIR, 'core.js'), fixture: join(FIXTURE_DIR, 'core.js') },
  { key: 'UI', label: 'src/ui.js', path: join(SRC_DIR, 'ui.js'), fixture: join(FIXTURE_DIR, 'ui.js') },
  { key: 'HOST', label: 'src/host.js', path: join(SRC_DIR, 'host.js'), fixture: null },
];

const warnings = [];
const errors = [];
const chunks = [];

const EXPORT_LINE = /^export default\s+[A-Za-z_$][\w$]*;\s*$/m;

function stripDefaultExport(text, label) {
  const lines = text.split('\n');
  let foundAt = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (EXPORT_LINE.test(lines[i])) {
      foundAt = i;
      break;
    }
  }
  if (foundAt < 0) {
    errors.push(`${label}: no trailing "export default NAME;" line to strip`);
    return text;
  }
  const clone = lines.slice();
  clone.splice(foundAt, 1);
  return clone.join('\n');
}

for (const src of SOURCES) {
  let file = src.path;
  if (!existsSync(file)) {
    if (useFixtures && src.fixture && existsSync(src.fixture)) {
      file = src.fixture;
      warnings.push(`${src.label} is missing — using ${relative(HERE, file)} for this build`);
    } else {
      errors.push(`missing source file: ${src.label} (${file})`);
      continue;
    }
  }
  const raw = readFileSync(file, 'utf8');
  if (!raw.trim()) {
    errors.push(`${src.label}: file is empty`);
    continue;
  }
  const stripped = stripDefaultExport(raw, src.label);
  const leftover = stripped
    .split('\n')
    .map((line, i) => [i + 1, line])
    .filter(([, line]) => /^\s*(?:import|export)\s/.test(line));
  if (leftover.length) {
    errors.push(
      `${src.label}: import/export statements survived stripping at line(s) ` +
        leftover.map(([n]) => n).join(', ')
    );
    continue;
  }
  chunks.push(`// ---- ${relative(HERE, file)} ----\n${stripped.trim()}`);
}

if (errors.length) {
  for (const w of warnings) process.stderr.write(`build: WARN ${w}\n`);
  for (const e of errors) process.stderr.write(`build: ERROR ${e}\n`);
  process.stderr.write('build: FAILED\n');
  process.exit(1);
}

const banner = warnings.length
  ? warnings.map((w) => `// build: WARN ${w}\n`).join('')
  : '';

const output = `${banner}${HEADER}\n${chunks.join('\n\n')}\n${FOOTER}`;

// Final guard: outside the header and the single trailing export, nothing may import/export.
const allowedImports = new Set([
  "import { atom, useValue, PALETTE_AREA, COMPOSER_AREAS, host } from '@hermes/plugin-sdk';",
  "import { useRef, useEffect } from 'react';",
  "import { jsx } from 'react/jsx-runtime';",
]);
const offenders = output
  .split('\n')
  .map((line, i) => [i + 1, line])
  .filter(([, line]) => /^\s*(?:import|export)\s/.test(line))
  .filter(([, line]) => !allowedImports.has(line.trim()))
  .filter(([, line]) => !/^export default __WT_PLUGIN;$/.test(line.trim()));

if (offenders.length) {
  for (const [n, line] of offenders) process.stderr.write(`build: ERROR stray statement line ${n}: ${line.trim()}\n`);
  process.stderr.write('build: FAILED\n');
  process.exit(1);
}

mkdirSync(dirname(outPath), { recursive: true });
const previous = existsSync(outPath) ? readFileSync(outPath, 'utf8') : null;
writeFileSync(outPath, output, 'utf8');

const bytes = statSync(outPath).size;
const rel = relative(HERE, outPath) || outPath;
const state = previous === output ? 'unchanged' : previous == null ? 'created' : 'updated';
process.stdout.write(`build: ${state} ${rel} (${bytes} bytes)\n`);
if (warnings.length) process.stdout.write(`build: ${warnings.length} warning(s) — peer sources substituted from harness fixtures\n`);
