/**
 * Single registry of every PostgreSQL session advisory lock key in the backend.
 * Keeping every lock key here (with a unit test enforcing uniqueness) prevents
 * two background tasks from accidentally contending on the same numeric key.
 */
export const ADVISORY_LOCK_KEYS = {
  /** First-run setup serialization (`SetupService`). */
  setup: 9001,
  /** Boot-time data backfills (intentionally shared by message-provider and request backfills). */
  bootBackfill: 1792000000,
  /** Daily agent usage rollup (`AgentUsageDailyService`). */
  agentUsageRollup: 1_802_700_000,
  /** Schema migrations (`runMigrationsWithLock`). */
  migrations: 4011985,
  /** Daily recording & log retention purge (`RequestRecordingRetentionService`). */
  recordingRetention: 4011986,
  /** Boot-time secret re-encryption (`SecretReencryptionService`). */
  secretReencryption: 4011987,
  /** Boot-time legacy recording migration (`RequestRecordingMigrationService`). */
  recordingMigration: 4011988,
  /** Hourly invalid-key log purge (`RequestRecordingRetentionService`). */
  invalidKeyRetention: 4011989,
} as const;
