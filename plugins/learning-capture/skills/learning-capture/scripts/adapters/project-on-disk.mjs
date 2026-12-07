import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { CORPUS_DIR } from '../core/entry-format.mjs';
import { chooseRoot } from '../core/project-root.mjs';
import { checkouts } from '../ports/checkouts.mjs';
import { real } from './paths.mjs';

function home() {
  try {
    return real(homedir());
  } catch {
    return null;
  }
}

function selfAndAncestorsBelowHome(start) {
  const stop = home();
  const dirs = [start];
  let dir = start;
  while (dir !== stop) {
    dir = dirname(dir);
    if (dir === stop || dir === dirname(dir)) break;
    dirs.push(dir);
  }
  return dirs;
}

function mainCheckout(dir) {
  try {
    const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(join(dir, '.git'), 'utf8'));
    const gitDir = resolve(dir, pointer[1]);
    const common = resolve(gitDir, readFileSync(join(gitDir, 'commondir'), 'utf8').trim());
    const bare = /^\s*bare\s*=\s*true\s*$/im.test(readFileSync(join(common, 'config'), 'utf8'));
    const main = real(dirname(common));
    return basename(common) === '.git' && !bare && main !== home() ? main : dir;
  } catch {
    return dir;
  }
}

export function projectRoot(startDir, sessionDir) {
  const start = real(startDir);
  return chooseRoot({ start, upwards: selfAndAncestorsBelowHome(start), sessionDir: sessionDir ? real(sessionDir) : null }, checkouts({
    holdsRepository: (dir) => existsSync(join(dir, '.git')),
    holdsCorpus: (dir) => existsSync(join(dir, CORPUS_DIR)),
    mainCheckout,
  }));
}
