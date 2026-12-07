import { definePort } from './define-port.mjs';

export const pending = definePort('pending', ['keep', 'has', 'clear', 'list']);
