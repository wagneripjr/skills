import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const IDENTITY = {
  GIT_AUTHOR_NAME: 'okf-test',
  GIT_AUTHOR_EMAIL: 'okf-test@example.com',
  GIT_COMMITTER_NAME: 'okf-test',
  GIT_COMMITTER_EMAIL: 'okf-test@example.com',
};

export const PROFILED_MANIFEST = 'okf_version: "0.2"\nrequired_keys: [id, type, status, description]\n';
export const IGNORED_DOT_DIR = '.scratch';
export const REQUIREMENT = 'docs/requirements/FR-001.md';

export function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...IDENTITY } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${r.stderr}`);
  return r.stdout;
}

export function write(path, body) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
}

export function profiledRepo(path) {
  mkdirSync(path, { recursive: true });
  git(path, 'init', '-q', '.');
  write(join(path, 'docs/okf.yaml'), PROFILED_MANIFEST);
  write(join(path, REQUIREMENT),
    '---\nid: FR-001\ntype: Requirement\nstatus: Done\ntitle: Place an order\ndescription: User submits a cart.\n---\n\nbody\n');
  write(join(path, '.gitignore'), `${IGNORED_DOT_DIR}/\n`);
  git(path, 'add', '-A');
  git(path, 'commit', '-qm', 'base');
  return path;
}

export function linkedWorktree(repo, path, branch) {
  mkdirSync(dirname(path), { recursive: true });
  git(repo, 'worktree', 'add', '-q', '-b', branch, path);
  return path;
}

export function rootHeading(root) {
  try {
    return readFileSync(join(root, 'index.md'), 'utf8').split('\n').find((line) => line.startsWith('# ')) ?? '';
  } catch {
    return '';
  }
}
