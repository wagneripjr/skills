#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Harness } from './lib/harness.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const h = new Harness('Native plugin packaging');
const json = path => JSON.parse(readFileSync(join(root, path), 'utf8'));
const claude = json('.claude-plugin/marketplace.json');
const codex = json('.agents/plugins/marketplace.json');
const expected = ['agent-cli', 'airflow-dags', 'doc-this', 'farley-score', 'human-cli', 'learning-capture', 'okf-maintain', 'platform-sre-kubernetes', 'postmortem', 'prototype-spike', 'requirements-elicitation'];
const names = value => value.plugins.map(item => item.name).sort().join(',');
h.equal('Claude marketplace carries all eleven plugins', names(claude), expected.join(','));
h.equal('Codex marketplace carries the same eleven plugins', names(codex), names(claude));
h.equal('marketplace identity is shared', codex.name, claude.name);
h.equal('marketplace release is current', claude.metadata.version, '7.5.0');
const contained = (base, path) => typeof path === 'string' && path.startsWith('./') && resolve(base, path).startsWith(`${resolve(base)}/`);
h.check('path guard rejects escape canary', !contained(root, './../outside'));
h.check('path guard accepts packaged path', contained(root, './plugins/doc-this'));
for (const entry of claude.plugins) {
  const base = join(root, entry.source);
  const version = { 'doc-this': '1.4.0', 'okf-maintain': '1.3.1', 'farley-score': '1.1.0', 'learning-capture': '1.1.0', 'postmortem': '1.3.1' }[entry.name] ?? '1.2.0';
  const native = codex.plugins.find(item => item.name === entry.name);
  h.equal(`${entry.name} uses local public source`, native?.source?.source, 'local');
  h.equal(`${entry.name} source is shared`, native?.source?.path, entry.source);
  h.check(`${entry.name} source stays inside repository`, contained(root, native?.source?.path));
  h.equal(`${entry.name} catalog version`, entry.version, version);
  for (const host of ['claude', 'codex', 'tessl', 'antigravity']) {
    const manifest = json(`${entry.source}/.${host}-plugin/plugin.json`);
    h.equal(`${entry.name} ${host} identity`, host === 'tessl' ? manifest.name.split('/').at(-1) : manifest.name, entry.name);
    h.equal(`${entry.name} ${host} version`, manifest.version, version);
  }
  const claudeManifest = json(`${entry.source}/.claude-plugin/plugin.json`);
  const agyManifest = json(`${entry.source}/.antigravity-plugin/plugin.json`);
  h.equal(`${entry.name} antigravity schema`, agyManifest.$schema, 'https://antigravity.google/schemas/v1/plugin.json');
  h.equal(`${entry.name} antigravity description matches Claude`, agyManifest.description, claudeManifest.description);
  h.equal(`${entry.name} antigravity license matches Claude`, agyManifest.license, claudeManifest.license);
  const manifest = json(`${entry.source}/.codex-plugin/plugin.json`);
  const skills = { 'doc-this': ['doc-this', 'doc-this-help', 'doc-this-promote', 'doc-this-viewer'], 'farley-score': ['farley-score', 'farley-score-coach'] }[entry.name] ?? [entry.name];
  h.equal(`${entry.name} exposes only public skills`, JSON.stringify(manifest.skills), JSON.stringify(skills.map(name => `./skills/${name}`)));
  for (const path of manifest.skills) h.check(`${entry.name} skill root exists: ${path}`, contained(base, path) && existsSync(join(base, path, 'SKILL.md')));
  h.check(`${entry.name} has no portable manifest overriding skill selection`, !existsSync(join(base, 'plugin.json')));
  if (['doc-this', 'learning-capture', 'okf-maintain'].includes(entry.name)) {
    h.equal(`${entry.name} selects native hook adapter`, manifest.hooks, './hooks/codex-hooks.json');
    h.check(`${entry.name} native hooks exist`, existsSync(join(base, manifest.hooks)));
    h.check(`${entry.name} Claude hooks remain available`, existsSync(join(base, 'hooks/hooks.json')));
    h.check(`${entry.name} Antigravity root hooks.json exists`, existsSync(join(base, 'hooks.json')));
    const agyHooks = json(`${entry.source}/hooks.json`);
    const group = agyHooks[entry.name];
    h.check(`${entry.name} Antigravity hooks.json defines its named hook group`, Boolean(group && typeof group === 'object'));
    const entries = Object.entries(group ?? {}).flatMap(([eventName, items]) =>
      (Array.isArray(items) ? items : []).flatMap((item) =>
        (Array.isArray(item?.hooks) ? item.hooks : [item]).map((hook) => [eventName, String(hook?.command ?? '')])));
    h.check(`${entry.name} Antigravity hooks.json registers relative Node scripts with matching event args`, entries.length > 0 && entries.every(([eventName, cmd]) => {
      const match = /^node (\.\/hooks\/[\w.-]+\.mjs)\s+(\S+)$/.exec(cmd);
      return Boolean(match && existsSync(join(base, match[1])) && match[2] === eventName);
    }), entries.map(([ev, cmd]) => `${ev}:${cmd}`).join(' | '));
  } else {
    h.check(`${entry.name} has no unexpected Antigravity hooks.json`, !existsSync(join(base, 'hooks.json')));
  }
  const skillDirs = readdirSync(join(base, 'skills')).filter((name) => existsSync(join(base, 'skills', name, 'SKILL.md')));
  for (const skillName of skillDirs) {
    const raw = readFileSync(join(base, 'skills', skillName, 'SKILL.md'), 'utf8');
    const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(raw);
    const bodyBytes = Buffer.byteLength((fm ? raw.slice(fm[0].length) : raw).trim(), 'utf8');
    if (bodyBytes > 24000) {
      const agyHooks = existsSync(join(base, 'hooks.json')) ? json(`${entry.source}/hooks.json`) : {};
      h.check(`${entry.name}/${skillName} exceeds 24000-byte loader cap and registers an Antigravity SessionStart notice`,
        Array.isArray(agyHooks[entry.name]?.SessionStart) && agyHooks[entry.name].SessionStart.length > 0);
    }
  }
}
h.equal('doc-this retains all fourteen skill payloads', readdirSync(join(root, 'plugins/doc-this/skills')).filter(name => existsSync(join(root, 'plugins/doc-this/skills', name, 'SKILL.md'))).length, 14);
h.done();
