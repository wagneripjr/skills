import { definePort } from './define-port.mjs';

export const WORKER_MARK = 'LEARNING_CAPTURE_WORKER';
export const WORKER_TIMEOUT_MS = 5 * 60_000;
export const RUN_LIMIT_MS = 2 * WORKER_TIMEOUT_MS;

export const worker = definePort('worker', ['propose']);
