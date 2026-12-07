#!/usr/bin/env node
import { commandPlace, runCommand } from './adapters/command-line.mjs';
import { corpusOnDisk } from './adapters/corpus-on-disk.mjs';
import { pluginVersion } from './adapters/plugin-files.mjs';
import { projectPorts } from './compose.mjs';
import { ENTRY_FORMAT, parseEntries } from './core/entry-format.mjs';

const usage = `usage:
  entries.mjs list [dir]   print id<TAB>file<TAB>Status for every entry; dir defaults to the project root's corpus
  entries.mjs --version
exit: 0 ok | 1 error | 2 usage`;

runCommand(import.meta.url, {
  usage,
  main([command, dir, ...rest]) {
    if (command === '--version' && dir === undefined) return { outcomes: [{ ok: true, text: `entries.mjs ${pluginVersion()} (entry-format ${ENTRY_FORMAT})` }] };
    if (command !== 'list' || rest.length > 0) return undefined;
    const corpus = dir ? corpusOnDisk(dir) : projectPorts(commandPlace()).corpora.inProject();
    return { outcomes: corpus.files().flatMap(({ path, text }) => parseEntries(text).map(({ id, fields }) => ({ ok: true, text: `${id}\t${path}\t${fields.Status ?? ''}` }))) };
  },
});
