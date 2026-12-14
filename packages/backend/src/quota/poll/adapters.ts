import { CLIENT_ADAPTERS } from './client-adapters';
import { DOCUMENTED_ADAPTERS } from './documented-adapters';
import type { QuotaPollAdapter } from './quota-poll.types';

/**
 * Every quota adapter, first match wins: the documented usage endpoints,
 * then the ones read from each provider's official client.
 */
export const QUOTA_POLL_ADAPTERS: QuotaPollAdapter[] = [...DOCUMENTED_ADAPTERS, ...CLIENT_ADAPTERS];
