import { definePort } from './define-port.mjs';

export const corpus = definePort('corpus', ['path', 'files', 'exclusively', 'add']);
export const corpora = definePort('corpora', ['root', 'machineLocal', 'decision', 'create', 'inProject', 'onThisMachine']);
