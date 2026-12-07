import { definePort } from './define-port.mjs';

export const checkouts = definePort('checkouts', ['holdsRepository', 'holdsCorpus', 'mainCheckout']);
