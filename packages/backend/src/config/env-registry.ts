/**
 * Single canonical registry of every environment variable read by the backend
 * or configured in the Docker Compose deployment.
 *
 * Verified automatically by `scripts/check-env-registry.mjs` (`npm run docs:env -- --check`):
 * - Every `process.env` variable read in `packages/backend/src/` must appear here.
 * - Every `docker`-scoped variable must appear in `docker/docker-compose.yml`.
 * - Every documented variable must match `docs/usuario/configuracao.md`.
 */

export type EnvScope = 'docker' | 'dev' | 'backfill' | 'internal' | 'legacy';

export interface EnvVarDefinition {
  name: string;
  scope: EnvScope;
  defaultValue: string;
  description: string;
  /** Whether the variable is expected in `docs/usuario/configuracao.md` tables (default: `scope === 'docker'`). */
  documented?: boolean;
}

export const ENV_REGISTRY: readonly EnvVarDefinition[] = [
  // Required / core runtime
  {
    name: 'DATABASE_URL',
    scope: 'docker',
    defaultValue: '',
    description: 'PostgreSQL connection string.',
  },
  {
    name: 'BETTER_AUTH_SECRET',
    scope: 'docker',
    defaultValue: '',
    description: 'Session signing secret (>=32 chars).',
  },
  {
    name: 'THINKER_ENCRYPTION_KEY',
    scope: 'docker',
    defaultValue: '',
    description:
      'AES-256-GCM key for credentials at rest (>=32 chars, distinct from BETTER_AUTH_SECRET).',
  },
  {
    name: 'THINKER_ENCRYPTION_KEY_PREVIOUS',
    scope: 'docker',
    defaultValue: '',
    description: 'Previous encryption key during boot-time secret rotation.',
  },
  {
    name: 'BETTER_AUTH_URL',
    scope: 'docker',
    defaultValue: 'http://localhost:2099',
    description: 'Public base URL of Thinker.',
  },
  {
    name: 'BETTER_AUTH_ALLOWED_HOSTS',
    scope: 'docker',
    defaultValue: '',
    description: 'Additional allowed Host patterns for Better Auth.',
  },
  {
    name: 'PORT',
    scope: 'docker',
    defaultValue: '2099',
    description: 'HTTP listening port inside the container.',
  },
  {
    name: 'HOST_PORT',
    scope: 'docker',
    defaultValue: '2099',
    description: 'Published host port in docker-compose.yml.',
  },
  {
    name: 'HOST_BIND_ADDRESS',
    scope: 'docker',
    defaultValue: '127.0.0.1',
    description: 'Host interface bound by docker-compose.yml.',
  },
  {
    name: 'BIND_ADDRESS',
    scope: 'dev',
    defaultValue: '127.0.0.1',
    description: 'Server bind address inside the process (0.0.0.0 in Dockerfile).',
  },
  {
    name: 'NODE_ENV',
    scope: 'dev',
    defaultValue: 'development',
    description: 'Node runtime environment (production in Dockerfile).',
  },
  {
    name: 'POSTGRES_PASSWORD',
    scope: 'docker',
    defaultValue: 'thinker',
    description: 'Password for the bundled PostgreSQL service.',
  },
  {
    name: 'THINKER_VERSION',
    scope: 'docker',
    defaultValue: 'latest',
    description: 'Docker image tag selected by docker-compose.yml.',
  },

  // Security, network, and access control
  {
    name: 'TRUSTED_PROXIES',
    scope: 'docker',
    defaultValue: '',
    description: 'Trusted reverse-proxy CIDRs or "none".',
  },
  {
    name: 'TRUST_PROXY',
    scope: 'legacy',
    defaultValue: '',
    description: 'Deprecated legacy name (warns at boot; replaced by TRUSTED_PROXIES).',
  },
  {
    name: 'THINKER_CORS_ORIGINS',
    scope: 'docker',
    defaultValue: '',
    description: 'Additional browser origins allowed by CORS.',
  },
  {
    name: 'CORS_ORIGIN',
    scope: 'dev',
    defaultValue: '',
    description: 'Dev frontend origin allowed by CORS and Better Auth.',
  },
  {
    name: 'FRAME_ANCESTORS',
    scope: 'internal',
    defaultValue: "'none'",
    description: 'CSP frame-ancestors directive override.',
  },
  {
    name: 'THINKER_DISABLE_HSTS',
    scope: 'docker',
    defaultValue: '',
    description: 'Suppresses plain-HTTP HSTS boot warning on LAN deploys.',
  },
  {
    name: 'THINKER_ALLOW_SIGNUP',
    scope: 'docker',
    defaultValue: 'false',
    description: 'Reopens public self-signup after initial setup.',
  },
  {
    name: 'THINKER_SETUP_TOKEN',
    scope: 'docker',
    defaultValue: '',
    description: 'Pre-configured one-time setup token for automated installs.',
  },
  {
    name: 'API_KEY',
    scope: 'docker',
    defaultValue: '',
    description: 'Static management API key (optional).',
  },
  {
    name: 'CLI_TOKEN_TTL_DAYS',
    scope: 'docker',
    defaultValue: '30',
    description: 'Sliding TTL (days) for CLI PAT tokens.',
  },
  {
    name: 'CLI_TOKEN_ABSOLUTE_TTL_DAYS',
    scope: 'docker',
    defaultValue: '90',
    description: 'Absolute max lifetime (days) for CLI PAT tokens.',
  },
  {
    name: 'MCP_ENABLED',
    scope: 'docker',
    defaultValue: 'auto',
    description: 'Enables/disables the remote MCP server.',
  },
  {
    name: 'THINKER_CIMD_ALLOW_PRIVATE',
    scope: 'docker',
    defaultValue: 'false',
    description: 'Allows private-network URLs in MCP CIMD metadata.',
  },
  {
    name: 'THINKER_PROVIDER_PRIVATE_URLS',
    scope: 'docker',
    defaultValue: 'false',
    description: 'Allows private/LAN base URLs for custom providers.',
  },
  {
    name: 'THINKER_WEBHOOK_ALLOW_PRIVATE',
    scope: 'docker',
    defaultValue: 'false',
    description: 'Allows private/LAN URLs in x-thinker-webhook header.',
  },
  {
    name: 'THINKER_HTTP_PROXY',
    scope: 'docker',
    defaultValue: '',
    description: 'Global outbound HTTP(S) proxy URL.',
  },
  {
    name: 'THINKER_NO_PROXY',
    scope: 'docker',
    defaultValue: '',
    description: 'Comma-separated bypass list for THINKER_HTTP_PROXY.',
  },
  {
    name: 'THINKER_METRICS_ENABLED',
    scope: 'docker',
    defaultValue: 'false',
    description: 'Enables the local Prometheus GET /metrics endpoint (off by default).',
  },
  {
    name: 'THINKER_METRICS_TOKEN',
    scope: 'docker',
    defaultValue: '',
    description:
      'Optional Bearer token for Prometheus scrapes on GET /metrics (enables /metrics when set).',
  },
  {
    name: 'SKIP_SSRF_VALIDATION',
    scope: 'dev',
    defaultValue: 'false',
    description: 'Test/dev-only SSRF bypass flag (ignored in production).',
  },

  // Recordings, retention, and invalid-key audit
  {
    name: 'THINKER_RECORDING_STORAGE',
    scope: 'docker',
    defaultValue: 'auto',
    description:
      'Attempt recording storage backend (auto=postgres, postgres, s3, filesystem, disabled).',
  },
  {
    name: 'THINKER_RECORDING_MAX_BYTES',
    scope: 'docker',
    defaultValue: '2097152',
    description: 'Per-attempt recorded response size cap in bytes.',
  },
  {
    name: 'THINKER_RECORDING_RETENTION_DAYS',
    scope: 'docker',
    defaultValue: '30',
    description: 'Default recording/log retention in days.',
  },
  {
    name: 'THINKER_RECORDING_FILESYSTEM_PATH',
    scope: 'docker',
    defaultValue: '/data/request-recordings',
    description: 'Directory for filesystem recording storage.',
  },
  {
    name: 'THINKER_RECORDING_S3_BUCKET',
    scope: 'docker',
    defaultValue: '',
    description: 'S3 bucket for attempt recordings.',
  },
  {
    name: 'THINKER_RECORDING_S3_ENDPOINT',
    scope: 'docker',
    defaultValue: '',
    description: 'Custom S3 endpoint URL.',
  },
  {
    name: 'THINKER_RECORDING_S3_REGION',
    scope: 'docker',
    defaultValue: '',
    description: 'S3 region.',
  },
  {
    name: 'THINKER_RECORDING_S3_ACCESS_KEY_ID',
    scope: 'docker',
    defaultValue: '',
    description: 'S3 access key id.',
  },
  {
    name: 'THINKER_RECORDING_S3_SECRET_ACCESS_KEY',
    scope: 'docker',
    defaultValue: '',
    description: 'S3 secret access key.',
  },
  {
    name: 'THINKER_RECORDING_S3_FORCE_PATH_STYLE',
    scope: 'docker',
    defaultValue: 'false',
    description: 'Force path-style S3 URLs.',
  },
  {
    name: 'THINKER_ALERTS_RETENTION_DAYS',
    scope: 'docker',
    defaultValue: '90',
    description: 'System alerts retention in days.',
  },
  {
    name: 'THINKER_INVALID_KEY_RECORD',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Record unauthenticated/invalid proxy key attempts.',
  },
  {
    name: 'THINKER_INVALID_KEY_RETENTION_HOURS',
    scope: 'docker',
    defaultValue: '24',
    description: 'Retention (hours) for invalid_key_requests.',
  },
  {
    name: 'THINKER_INVALID_KEY_MAX_ROWS_PER_HOUR',
    scope: 'docker',
    defaultValue: '20',
    description: 'Max distinct invalid-key rows per IP per hour.',
  },

  // Branding
  {
    name: 'THINKER_TITLE',
    scope: 'docker',
    defaultValue: 'Thinker',
    description: 'Custom sidebar title.',
  },
  {
    name: 'THINKER_LOGO_URL',
    scope: 'docker',
    defaultValue: '',
    description: 'Custom logo URL (relative or http/https).',
  },
  {
    name: 'THINKER_HIDE_INFO',
    scope: 'docker',
    defaultValue: 'false',
    description: 'Hide version and docs link in topbar.',
  },

  // Providers, local runtimes, and catalogs
  {
    name: 'OLLAMA_HOST',
    scope: 'docker',
    defaultValue: 'http://localhost:11434',
    description: 'Ollama base URL.',
  },
  {
    name: 'THINKER_LLAMACPP_BASE_URL',
    scope: 'docker',
    defaultValue: 'http://localhost:8080',
    description: 'llama.cpp base URL.',
  },
  {
    name: 'THINKER_LMSTUDIO_BASE_URL',
    scope: 'docker',
    defaultValue: 'http://localhost:1234',
    description: 'LM Studio base URL.',
  },
  {
    name: 'THINKER_VLLM_BASE_URL',
    scope: 'docker',
    defaultValue: 'http://localhost:8000',
    description: 'vLLM base URL.',
  },
  {
    name: 'THINKER_SGLANG_BASE_URL',
    scope: 'docker',
    defaultValue: 'http://localhost:30000',
    description: 'SGLang base URL.',
  },
  {
    name: 'THINKER_LOCAL_OPENAI_BASE_URL',
    scope: 'docker',
    defaultValue: 'http://localhost:8000',
    description: 'Generic local OpenAI-compatible server base URL.',
  },
  {
    name: 'THINKER_SEARXNG_BASE_URL',
    scope: 'docker',
    defaultValue: '',
    description: 'SearXNG base URL for web search.',
  },
  {
    name: 'THINKER_CATALOG_SYNC',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Enable periodic model/pricing catalog sync.',
  },
  {
    name: 'THINKER_DISCOVERY_INTERVAL_HOURS',
    scope: 'docker',
    defaultValue: '6',
    description: 'Model discovery interval (hours).',
  },
  {
    name: 'THINKER_QUOTA_POLLING',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Enable provider quota polling.',
  },
  {
    name: 'THINKER_QUOTA_POLL_INTERVAL_MINUTES',
    scope: 'docker',
    defaultValue: '10',
    description: 'Provider quota polling interval (minutes).',
  },
  {
    name: 'THINKER_GEMINI_STORE',
    scope: 'docker',
    defaultValue: 'false',
    description: 'Enable Gemini store option.',
  },

  // Proxy, streaming, retries, and rate limits
  {
    name: 'PROVIDER_TIMEOUT_MS',
    scope: 'docker',
    defaultValue: '120000',
    description: 'Upstream provider request timeout (ms).',
  },
  {
    name: 'STREAM_WARMUP_MS',
    scope: 'docker',
    defaultValue: '120000',
    description: 'Cloud stream first-byte timeout (ms).',
  },
  {
    name: 'THINKER_LOCAL_STREAM_WARMUP_MS',
    scope: 'docker',
    defaultValue: '600000',
    description: 'Local runtime stream warmup timeout (ms).',
  },
  {
    name: 'STREAM_IDLE_TIMEOUT_MS',
    scope: 'docker',
    defaultValue: '180000',
    description: 'Stream idle timeout between events (ms).',
  },
  {
    name: 'CODEX_SEMANTIC_OUTPUT_TIMEOUT_MS',
    scope: 'docker',
    defaultValue: '60000',
    description: 'ChatGPT Codex semantic output timeout (ms).',
  },
  {
    name: 'THINKER_EMPTY_RESPONSE_FALLBACK',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Trigger fallback on empty upstream responses.',
  },
  {
    name: 'THINKER_EMBEDDED_ERROR_CHECK',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Detect error payloads inside HTTP 200 responses.',
  },
  {
    name: 'THINKER_STREAM_ERROR_PEEK',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Peek stream start for early upstream errors before committing 200.',
  },
  {
    name: 'THINKER_STREAM_PEEK_MS',
    scope: 'docker',
    defaultValue: '20000',
    description: 'Max stream peek wait (ms).',
  },
  {
    name: 'THINKER_STREAM_PEEK_MAX_BYTES',
    scope: 'docker',
    defaultValue: '262144',
    description: 'Max bytes buffered while peeking stream start.',
  },
  {
    name: 'THINKER_UPSTREAM_RETRY_MODE',
    scope: 'docker',
    defaultValue: 'last-route',
    description: 'Upstream transient retry mode (last-route, always, off).',
  },
  {
    name: 'THINKER_UPSTREAM_RETRIES',
    scope: 'docker',
    defaultValue: '1',
    description: 'Max same-route upstream retries (0-5).',
  },
  {
    name: 'THINKER_UPSTREAM_RETRY_DELAY_MS',
    scope: 'docker',
    defaultValue: '1000',
    description: 'Base backoff delay for upstream retries (ms).',
  },
  {
    name: 'THINKER_UPSTREAM_RETRY_STATUSES',
    scope: 'docker',
    defaultValue: '500,502,503',
    description: 'HTTP status codes treated as retryable.',
  },
  {
    name: 'THINKER_UPSTREAM_RETRY_MAX_WAIT_MS',
    scope: 'docker',
    defaultValue: '5000',
    description: 'Max provider-requested Retry-After wait honored (ms).',
  },
  {
    name: 'THINKER_LIVE_CONTEXT',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Poll live n_ctx from llama.cpp servers.',
  },
  {
    name: 'THINKER_LIVE_CONTEXT_TTL_MS',
    scope: 'docker',
    defaultValue: '60000',
    description: 'Live context cache TTL (ms).',
  },
  {
    name: 'THINKER_LIVE_CONTEXT_FAIL_TTL_MS',
    scope: 'docker',
    defaultValue: '30000',
    description: 'Live context failure cache TTL (ms).',
  },
  {
    name: 'THINKER_LIVE_CONTEXT_TIMEOUT_MS',
    scope: 'docker',
    defaultValue: '1500',
    description: 'Live context probe timeout (ms).',
  },
  {
    name: 'THINKER_LIVE_CONTEXT_STALE_MS',
    scope: 'docker',
    defaultValue: '600000',
    description: 'Live context stale grace window (ms).',
  },
  {
    name: 'THINKER_SERVED_PROVIDER_CAPTURE',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Record actual served provider/model metadata.',
  },
  {
    name: 'THINKER_COMPLETION_REPAIR',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Repair OpenAI-compatible reasoning/tool/JSON responses.',
  },
  {
    name: 'THINKER_JSON_FAILOVER',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Fail over when non-streaming JSON response_format has no JSON.',
  },
  {
    name: 'THINKER_SERVED_MODEL_CHECK',
    scope: 'docker',
    defaultValue: 'openrouter,kilo,requesty',
    description: 'Providers checked for served-model family mismatch.',
  },
  {
    name: 'THINKER_BEDROCK_RUNTIME_CHAT_VIA_RESPONSES',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Route Bedrock Runtime GPT tool/reasoning chat via Responses.',
  },
  {
    name: 'THINKER_CONCURRENCY_MAX',
    scope: 'docker',
    defaultValue: '10',
    description: 'Max concurrent proxy requests per tenant per replica.',
  },
  {
    name: 'THINKER_RATE_MAX_REQUESTS',
    scope: 'docker',
    defaultValue: '200',
    description: 'Max proxy requests per minute per tenant per replica.',
  },
  {
    name: 'THINKER_IP_RATE_MAX_REQUESTS',
    scope: 'docker',
    defaultValue: '500',
    description: 'Max proxy requests per minute per IP per replica.',
  },
  {
    name: 'THROTTLE_LIMIT',
    scope: 'docker',
    defaultValue: '100',
    description: 'Management API throttle max requests per window.',
  },
  {
    name: 'THROTTLE_TTL',
    scope: 'docker',
    defaultValue: '60000',
    description: 'Management API throttle window (ms).',
  },

  // Email and OAuth providers
  {
    name: 'EMAIL_PROVIDER',
    scope: 'docker',
    defaultValue: '',
    description: 'Email provider for auth emails (resend, mailgun, sendgrid).',
  },
  {
    name: 'EMAIL_API_KEY',
    scope: 'docker',
    defaultValue: '',
    description: 'Auth email provider API key.',
  },
  {
    name: 'EMAIL_DOMAIN',
    scope: 'docker',
    defaultValue: '',
    description: 'Mailgun sending domain.',
  },
  {
    name: 'EMAIL_FROM',
    scope: 'docker',
    defaultValue: '',
    description: 'From address for auth emails.',
  },
  {
    name: 'NOTIFICATION_FROM_EMAIL',
    scope: 'legacy',
    defaultValue: '',
    description: 'Legacy fallback alias for EMAIL_FROM.',
  },
  {
    name: 'MAILGUN_API_KEY',
    scope: 'legacy',
    defaultValue: '',
    description: 'Legacy Mailgun API key alias.',
  },
  {
    name: 'MAILGUN_DOMAIN',
    scope: 'legacy',
    defaultValue: '',
    description: 'Legacy Mailgun domain alias.',
  },
  {
    name: 'GOOGLE_CLIENT_ID',
    scope: 'docker',
    defaultValue: '',
    description: 'Google social login OAuth client id.',
  },
  {
    name: 'GOOGLE_CLIENT_SECRET',
    scope: 'docker',
    defaultValue: '',
    description: 'Google social login OAuth client secret.',
  },
  {
    name: 'GITHUB_CLIENT_ID',
    scope: 'docker',
    defaultValue: '',
    description: 'GitHub social login OAuth client id.',
  },
  {
    name: 'GITHUB_CLIENT_SECRET',
    scope: 'docker',
    defaultValue: '',
    description: 'GitHub social login OAuth client secret.',
  },
  {
    name: 'DISCORD_CLIENT_ID',
    scope: 'docker',
    defaultValue: '',
    description: 'Discord social login OAuth client id.',
  },
  {
    name: 'DISCORD_CLIENT_SECRET',
    scope: 'docker',
    defaultValue: '',
    description: 'Discord social login OAuth client secret.',
  },
  {
    name: 'OPENAI_OAUTH_CLIENT_ID',
    scope: 'docker',
    defaultValue: '',
    description: 'Override built-in OpenAI OAuth client id.',
  },
  {
    name: 'MINIMAX_OAUTH_CLIENT_ID',
    scope: 'docker',
    defaultValue: '',
    description: 'Override built-in MiniMax OAuth client id.',
  },
  {
    name: 'KIRO_OIDC_REGION',
    scope: 'docker',
    defaultValue: 'us-east-1',
    description: 'AWS region for Kiro OIDC device auth.',
  },
  {
    name: 'KIRO_START_URL',
    scope: 'docker',
    defaultValue: '',
    description: 'IAM Identity Center start URL for Kiro OAuth.',
  },

  // Database, rollup, and operations
  {
    name: 'DB_POOL_MAX',
    scope: 'docker',
    defaultValue: '10',
    description: 'Application PostgreSQL pool size.',
  },
  {
    name: 'AUTH_DB_POOL_MAX',
    scope: 'docker',
    defaultValue: '5',
    description: 'Better Auth PostgreSQL pool size.',
  },
  {
    name: 'DB_TUNE_SESSION',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Apply PostgreSQL session planner defaults (random_page_cost) at boot.',
  },
  {
    name: 'RUN_MIGRATIONS_ON_BOOT',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Run TypeORM migrations automatically on boot.',
  },
  {
    name: 'SHUTDOWN_DRAIN_MS',
    scope: 'docker',
    defaultValue: '10000',
    description: 'Graceful drain delay on SIGTERM (ms).',
  },
  {
    name: 'AGENT_USAGE_DAILY_WORKER',
    scope: 'docker',
    defaultValue: 'true',
    description: 'Enable background daily usage rollup worker.',
  },
  {
    name: 'AGENT_USAGE_DAILY_READS',
    scope: 'docker',
    defaultValue: 'auto',
    description: 'Force daily rollup reads on/off.',
  },
  {
    name: 'AGENT_USAGE_DAILY_READ_TENANTS',
    scope: 'docker',
    defaultValue: '',
    description: 'Comma-separated tenant ids opted into rollup reads.',
  },
  {
    name: 'AGENT_USAGE_DAILY_BATCH_SIZE',
    scope: 'docker',
    defaultValue: '250',
    description: 'Rows per rollup batch.',
  },
  {
    name: 'AGENT_USAGE_DAILY_RUN_BUDGET_MS',
    scope: 'docker',
    defaultValue: '5000',
    description: 'Time budget per rollup tick (ms).',
  },

  // Dev, CLI, migration, and backfill-only variables
  {
    name: 'FRONTEND_PORT',
    scope: 'dev',
    defaultValue: '',
    description: 'Dev frontend port added to trusted origins.',
  },
  {
    name: 'THINKER_DEV_LOOPBACK_AUTH',
    scope: 'dev',
    defaultValue: '',
    description: 'Dev-only loopback auth opt-in (ignored in production).',
  },
  {
    name: 'THINKER_EMBEDDED',
    scope: 'internal',
    defaultValue: '',
    description: 'Set when backend runs in embedded CLI mode.',
  },
  {
    name: 'THINKER_FRONTEND_DIR',
    scope: 'internal',
    defaultValue: '',
    description: 'Override path to built frontend static assets.',
  },
  {
    name: 'THINKER_MIGRATION_FORCE',
    scope: 'internal',
    defaultValue: '',
    description: 'Bypass migration safety checks in CLI runner.',
  },
  {
    name: 'DATABASE_UNPOOLED_URL',
    scope: 'backfill',
    defaultValue: '',
    description: 'Direct unpooled PostgreSQL URL for migrations/backfills.',
  },
  {
    name: 'MIGRATION_DATABASE_URL',
    scope: 'backfill',
    defaultValue: '',
    description: 'Dedicated PostgreSQL URL for running migrations.',
  },
  {
    name: 'BACKFILL_DATABASE_URL',
    scope: 'backfill',
    defaultValue: '',
    description: 'Dedicated PostgreSQL URL for backfill CLIs.',
  },
  {
    name: 'BACKFILL_BATCH_SIZE',
    scope: 'backfill',
    defaultValue: '500',
    description: 'Batch size for backfill CLIs.',
  },
  {
    name: 'BACKFILL_LOCK_TIMEOUT_MS',
    scope: 'backfill',
    defaultValue: '2000',
    description: 'lock_timeout (ms) for backfill CLIs.',
  },
  {
    name: 'BACKFILL_STATEMENT_TIMEOUT_MS',
    scope: 'backfill',
    defaultValue: '30000',
    description: 'statement_timeout (ms) for backfill CLIs.',
  },
  {
    name: 'BACKFILL_THROTTLE_MS',
    scope: 'backfill',
    defaultValue: '100',
    description: 'Pause between backfill batches (ms).',
  },
  {
    name: 'BACKFILL_MAX_RETRIES',
    scope: 'backfill',
    defaultValue: '5',
    description: 'Max retries per failed backfill batch.',
  },
  {
    name: 'BACKFILL_RETRY_BACKOFF_MS',
    scope: 'backfill',
    defaultValue: '500',
    description: 'Initial backoff for backfill retries (ms).',
  },
  {
    name: 'TZ',
    scope: 'internal',
    defaultValue: 'UTC',
    description: 'Process timezone (forced to UTC at boot; warns if overridden).',
  },
] as const;
