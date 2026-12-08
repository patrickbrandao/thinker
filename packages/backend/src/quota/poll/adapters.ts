import { DOCUMENTED_ADAPTERS } from './documented-adapters';
import type { QuotaPollAdapter } from './quota-poll.types';

/** Every quota adapter, first match wins. */
export const QUOTA_POLL_ADAPTERS: QuotaPollAdapter[] = [...DOCUMENTED_ADAPTERS];
