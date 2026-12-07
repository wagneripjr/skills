import { definePort } from './define-port.mjs';

export const transcript = definePort('transcript', ['path', 'size', 'records']);
