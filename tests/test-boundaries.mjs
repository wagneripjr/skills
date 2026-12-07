#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Harness } from './lib/harness.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DOCUMENT = 'docs/BOUNDARIES.md';
const MAY_IMPORT = {
  core: ['core', 'port'],
  port: ['port'],
  adapter: ['core', 'port', 'adapter', 'platform'],
  'entry point': ['core', 'port', 'adapter', 'entry point'],
};
const IN_SCOPE = /^(plugins\/learning-capture\/|scripts\/capture-model\/|scripts\/measure-capture-model\.mjs$)/;
const NOT_TOUCHED_YET = ['plugins/learning-capture/skills/learning-capture/scripts/extract-skill.mjs'];
const FOLDER_ROLE = { core: 'core', ports: 'port', adapters: 'adapter' };
const PLATFORM_WORD = /\b(process|Buffer|globalThis|global|fetch|console|WebSocket|setTimeout|setInterval|setImmediate|eval|Function|import\.meta)\b/;
const RUNTIME_IMPORT = /\b(import\s*\(|import\s*\/[*/]|require\b|createRequire|getBuiltinModule)/;
const LIST_IMPORTS = `
  const { SourceTextModule } = require('node:vm');
  const texts = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
  const imports = (module) => module.moduleRequests?.map(({ specifier }) => specifier) ?? module.dependencySpecifiers;
  process.stdout.write(JSON.stringify(texts.map((text) => imports(new SourceTextModule(text)))));
`;

const h = new Harness('module boundaries — an import that crosses them fails');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

function rolesIn(markdown) {
  const roles = {};
  let folder = '';
  for (const line of markdown.split('\n')) {
    folder = /^## (\S+)$/.exec(line)?.[1] ?? folder;
    const row = /^\| `([^`]+\.mjs)` \| ([^|]+) \| [^|]+ \|$/.exec(line);
    if (row) roles[`${folder}/${row[1]}`] = row[2];
  }
  return roles;
}

const importsOf = (texts) => JSON.parse(execFileSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', '-e', LIST_IMPORTS], { input: JSON.stringify(texts), encoding: 'utf8' }));

function kindOf(path, specifier, roles) {
  if (specifier.startsWith('node:') || builtinModules.includes(specifier)) return 'platform';
  if (!specifier.startsWith('.')) return 'a package';
  return roles[posix.join(posix.dirname(path), specifier)] ?? 'a module without a role';
}

function crossingsIn(path, text, imports, roles) {
  const role = roles[path];
  const found = imports.map((specifier) => [specifier, kindOf(path, specifier, roles)])
    .filter(([, kind]) => !MAY_IMPORT[role].includes(kind))
    .map(([specifier, kind]) => `${path}: ${role} imports ${kind} (${specifier})`);
  const words = [RUNTIME_IMPORT, ...(role === 'core' || role === 'port' ? [PLATFORM_WORD] : [])].map((pattern) => pattern.exec(text)).filter(Boolean);
  return [...found, ...words.map(([word]) => `${path}: ${role} uses ${word}`)];
}

function crossings(files, roles) {
  const imports = importsOf(files.map(([, text]) => text));
  return files.map(([path, text], index) => crossingsIn(path, text, imports[index], roles));
}

const misfiled = (roles) => Object.entries(roles).filter(([path, role]) => (FOLDER_ROLE[posix.basename(posix.dirname(path))] ?? role) !== role).map(([path]) => path);

const roles = rolesIn(read(DOCUMENT));
const modules = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0').filter((path) => path.endsWith('.mjs') && IN_SCOPE.test(path) && existsSync(join(ROOT, path)));

h.section('the document and the tree name the same modules');
h.check('every role is core, port, adapter or entry point', Object.values(roles).every((role) => role in MAY_IMPORT), [...new Set(Object.values(roles))].join());
h.check('all four roles are in use', Object.keys(MAY_IMPORT).every((role) => Object.values(roles).includes(role)));
h.equal('each module has a row, and each row a module', Object.keys(roles).sort().join('\n'), modules.filter((path) => !NOT_TOUCHED_YET.includes(path)).sort().join('\n'));

h.equal('canary: a core module listed as an adapter is found', misfiled({ 'a/core/x.mjs': 'adapter', 'a/ports/y.mjs': 'port' }).join(), 'a/core/x.mjs');
h.equal('a module in core/, ports/ or adapters/ has that role', misfiled(roles).join(), '');

h.section('canaries: each forbidden import is found');
const SAMPLE = { 'a/core.mjs': 'core', 'a/port.mjs': 'port', 'a/adapter.mjs': 'adapter', 'a/entry.mjs': 'entry point' };
const FORBIDDEN = [
  ['core to a platform module', 'a/core.mjs', "import { readFileSync } from 'node:fs';"],
  ['core to a platform module without the prefix', 'a/core.mjs', "import fs from 'fs';"],
  ['core to an adapter', 'a/core.mjs', "import { x } from './adapter.mjs';"],
  ['core to an adapter over several lines', 'a/core.mjs', "import {\n  x,\n  y,\n} from './adapter.mjs';"],
  ['core re-exporting an adapter', 'a/core.mjs', "export * from './adapter.mjs';"],
  ['core importing at run time', 'a/core.mjs', "const fs = await import('node:fs');"],
  ['core to a platform module, second on its line', 'a/core.mjs', "import { x } from './port.mjs'; import { rmSync } from 'node:fs';"],
  ['core to a platform module behind a comment', 'a/core.mjs', "/* files */ import { rmSync /* it's */ } from 'node:fs';"],
  ['core using a platform global', 'a/core.mjs', 'const home = process.env.HOME;'],
  ['core taking a platform global apart', 'a/core.mjs', 'const { env } = process;'],
  ['entry point loading a platform module at run time', 'a/entry.mjs', "const { rmSync } = process.getBuiltinModule('node:fs');"],
  ['port to the core', 'a/port.mjs', "import { x } from './core.mjs';"],
  ['adapter to an entry point', 'a/adapter.mjs', "import './entry.mjs';"],
  ['entry point to a platform module', 'a/entry.mjs', "import { join } from 'node:path';"],
  ['adapter to a package', 'a/adapter.mjs', "import x from 'left-pad';"],
  ['adapter to a module without a role', 'a/adapter.mjs', "import { x } from './unknown.mjs';"],
];
crossings(FORBIDDEN.map(([, path, text]) => [path, text]), SAMPLE).forEach((found, index) => h.equal(FORBIDDEN[index][0], found.length, 1));
h.equal('control: allowed imports pass', crossings([
  ['a/core.mjs', "import { x } from './port.mjs';\nconst said = 'it processed what is required';"],
  ['a/adapter.mjs', "import { readFileSync } from 'node:fs';\nimport { x } from './core.mjs';\nprocess.exitCode = 1;"],
  ['a/entry.mjs', "import { x } from './adapter.mjs';\nimport { y } from './core.mjs';"],
], SAMPLE).flat().join(), '');

h.section('the tree');
const found = crossings(modules.filter((path) => path in roles).map((path) => [path, read(path)]), roles).flat();
h.check(`no import crosses a boundary in ${modules.length} modules`, modules.length > 0 && found.length === 0, found.join('\n        '));

h.section('nothing is defined twice');
const namesIn = (path, text) => [...text.matchAll(/^(?:export )?(?:const|let|var|(?:async )?function\*?|class) (\w+)/gm)].map((match) => [match[1], path]);
const repeated = (names) => names.filter(([name], index) => name !== 'usage' && names.findIndex(([other]) => other === name) !== index).map(([name, path]) => `${name} (${path})`);
const names = Object.keys(roles).flatMap((path) => namesIn(path, read(path)));
h.equal('canary: a name declared in two modules is found', repeated([...namesIn('a', 'const LIMIT = 1;'), ...namesIn('b', 'export const LIMIT = 2;')]).join(), 'LIMIT (b)');
h.check(`${names.length} top-level names, each declared in one module (a command's own usage text aside)`, names.length > 0 && repeated(names).length === 0, repeated(names).join(', '));

h.done();
