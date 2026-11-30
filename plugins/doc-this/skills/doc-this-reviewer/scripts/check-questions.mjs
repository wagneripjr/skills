#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 'usage: check-questions.mjs <output_folder> [--manifest <file-manifest.json>]';
const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEFAULT_MANIFEST = '.doc-this/context/file-manifest.json';
const ENTRY_SHAPE = '### 🔴 Q-<AREA>-<NNN> — <question>';

const ENTRY = /^###\s+🔴\s+(Q-[A-Z0-9]+(?:-[A-Z0-9]+)*)\s+—\s+\S/u;
const STRAY = /^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|\|\s*)?🔴/u;
const FIELD = /^\s*[-*]\s+\*\*(Searched|Probes|Answer)\*\*:(.*)$/;
const CONTINUATION = /^\s+\S/;
const SECTION_END = /^#{1,3}\s/;
const REQUIRED = ['Searched', 'Probes', 'Answer'];
const MUST_HAVE_TEXT = ['Searched', 'Probes'];

function usageError(reason) {
  process.stderr.write(`check-questions: ${reason}\n${USAGE}\n`);
  process.exit(2);
}

function pluginVersion() {
  return JSON.parse(readFileSync(join(PLUGIN_ROOT, '.claude-plugin/plugin.json'), 'utf8')).version;
}

function parseArgs(argv) {
  const args = { folder: '', manifest: '', manifestGiven: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--version') {
      process.stdout.write(`check-questions ${pluginVersion()}\n`);
      process.exit(0);
    } else if (a === '-h' || a === '--help') {
      process.stdout.write(`${USAGE}\n`);
      process.exit(0);
    } else if (a === '--manifest') {
      if (i + 1 >= argv.length) usageError('--manifest needs a value');
      args.manifest = argv[++i];
      args.manifestGiven = true;
    } else if (a.startsWith('-')) {
      usageError(`unknown flag: ${a}`);
    } else if (!args.folder) {
      args.folder = a;
    } else {
      usageError(`unexpected extra argument: ${a}`);
    }
  }
  if (!args.folder) usageError('<output_folder> is required');
  if (!existsSync(args.folder) || !statSync(args.folder).isDirectory()) {
    usageError(`<output_folder> is not a directory: ${args.folder}`);
  }
  if (!args.manifest) args.manifest = DEFAULT_MANIFEST;
  return args;
}

function loadSourcePaths(manifestPath, given) {
  if (!existsSync(manifestPath)) {
    if (given) usageError(`manifest not found: ${manifestPath}`);
    return null;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  return (manifest.files ?? []).filter(f => f.class === 'source').map(f => f.path);
}

function questionFiles(dir) {
  const found = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && !e.name.startsWith('.')) found.push(...questionFiles(join(dir, e.name)));
    else if (e.isFile() && e.name === 'questions.md') found.push(join(dir, e.name));
  }
  return found.sort();
}

function probedSourcePaths(value, sourcePaths) {
  const exact = new Set(sourcePaths);
  const hits = [];
  for (const raw of value.split(/[\s`'"(),;<>[\]]+/)) {
    const token = raw.replace(/[.,:;]+$/, '').replace(/:\d+(?:-\d+)?$/, '').replace(/^\.\//, '');
    if (!token) continue;
    if (exact.has(token) || (token.endsWith('/') && sourcePaths.some(p => p.startsWith(token)))) hits.push(token);
  }
  return hits;
}

function checkText(text, sourcePaths) {
  const findings = [];
  const seen = new Set();
  let entries = 0;
  let current = null;
  let lastField = null;

  const close = () => {
    if (!current) return;
    for (const name of REQUIRED) {
      if (!current.fields[name]) findings.push({ line: current.line, id: current.id, msg: `missing **${name}**:` });
    }
    for (const name of MUST_HAVE_TEXT) {
      const field = current.fields[name];
      if (field && !/[\p{L}\p{N}]/u.test(field.value)) {
        findings.push({ line: field.line, id: current.id, msg: `**${name}** is empty` });
      }
    }
    const probes = current.fields.Probes;
    if (probes && sourcePaths) {
      for (const hit of probedSourcePaths(probes.value, sourcePaths)) {
        findings.push({
          line: probes.line,
          id: current.id,
          msg: `probe names a manifest source file (${hit}): read it and write 🟢 — a gap the repository answers is self-inflicted`,
        });
      }
    }
    current = null;
    lastField = null;
  };

  text.split(/\r?\n/).forEach((line, index) => {
    const lineNo = index + 1;
    const entry = ENTRY.exec(line);
    if (entry) {
      close();
      entries++;
      if (seen.has(entry[1])) findings.push({ line: lineNo, id: entry[1], msg: 'ID already used in this file' });
      seen.add(entry[1]);
      current = { id: entry[1], line: lineNo, fields: {} };
      return;
    }
    if (STRAY.test(line)) {
      findings.push({ line: lineNo, id: null, msg: `🔴 outside the entry shape "${ENTRY_SHAPE}"` });
      return;
    }
    if (SECTION_END.test(line)) {
      close();
      return;
    }
    if (!current) return;
    const field = FIELD.exec(line);
    if (field) {
      if (current.fields[field[1]]) findings.push({ line: lineNo, id: current.id, msg: `**${field[1]}** appears twice` });
      lastField = { value: field[2].trim(), line: lineNo };
      current.fields[field[1]] = lastField;
    } else if (lastField && CONTINUATION.test(line)) {
      lastField.value = `${lastField.value} ${line.trim()}`.trim();
    }
  });
  close();
  return { entries, findings };
}

const args = parseArgs(process.argv.slice(2));
const sourcePaths = loadSourcePaths(args.manifest, args.manifestGiven);
const files = questionFiles(args.folder);
if (files.length === 0) {
  process.stdout.write(`check-questions: no questions.md under ${args.folder}: nothing was checked\n`);
  process.exit(3);
}

let entries = 0;
let total = 0;
for (const file of files) {
  const result = checkText(readFileSync(file, 'utf8'), sourcePaths);
  entries += result.entries;
  total += result.findings.length;
  const rel = relative(process.cwd(), file);
  for (const f of result.findings) process.stdout.write(`${rel}:${f.line}: ${f.id ?? '-'} ${f.msg}\n`);
}
const manifestNote = sourcePaths ? `${sourcePaths.length} source paths` : `absent (${args.manifest}), probe check skipped`;
process.stdout.write(`check-questions: ${files.length} file(s), ${entries} entr${entries === 1 ? 'y' : 'ies'}, ${total} finding(s); manifest: ${manifestNote}\n`);
process.exit(total > 0 ? 1 : 0);
