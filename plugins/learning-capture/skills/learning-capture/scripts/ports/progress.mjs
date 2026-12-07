import { definePort } from './define-port.mjs';

export const progress = definePort('progress', ['read', 'write', 'exclusively']);
