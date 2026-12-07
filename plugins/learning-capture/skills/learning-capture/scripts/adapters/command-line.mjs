import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDirectory, isFile } from './paths.mjs';

const HELP = ['-h', '--help'];

export const readInput = () => readFileSync(0, 'utf8');

export function commandPlace(dir) {
  const start = resolve(dir ?? process.cwd());
  if (!isDirectory(start)) throw new Error(`not a directory: ${start}`);
  return [start, dir ?? process.env.CLAUDE_PROJECT_DIR];
}

function run({ usage, main }, argv) {
  if (argv.some((arg) => HELP.includes(arg))) return { outcomes: [{ ok: true, text: usage }] };
  try {
    return main(argv) ?? { outcomes: [{ ok: false, text: usage }], exit: 2 };
  } catch (err) {
    return { outcomes: [{ ok: false, text: `error: ${err.message}` }] };
  }
}

export function runCommand(moduleUrl, command) {
  const invoked = process.argv[1];
  if (!invoked || !isFile(invoked) || moduleUrl !== pathToFileURL(realpathSync(invoked)).href) return;
  const { outcomes, exit } = run(command, process.argv.slice(2));
  for (const { ok, text } of outcomes) (ok ? process.stdout : process.stderr).write(`${text}\n`);
  process.exitCode = exit ?? (outcomes.every(({ ok }) => ok) ? 0 : 1);
}
