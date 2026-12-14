import { DataSource } from 'typeorm';
import { RemoveComplexityAndSpecificityRouting1807100000000 } from '../src/database/migrations/1807100000000-RemoveComplexityAndSpecificityRouting';

/**
 * Migration-replay specs revert older migrations that still ALTER
 * `specificity_assignments`. That table is dropped by
 * RemoveComplexityAndSpecificityRouting (ADR 0018), whose down migration does
 * not recreate it, so restore its last shape (empty) before reverting.
 */
export async function restoreLegacyRoutingSchema(ds: DataSource): Promise<void> {
  const qr = ds.createQueryRunner();
  try {
    await new RemoveComplexityAndSpecificityRouting1807100000000().down(qr);
  } finally {
    await qr.release();
  }
  await ds.query(`
    CREATE TABLE IF NOT EXISTS "specificity_assignments" (
      "id" varchar PRIMARY KEY,
      "agent_id" varchar NOT NULL,
      "category" varchar NOT NULL,
      "is_active" boolean NOT NULL DEFAULT false,
      "override_route" jsonb,
      "auto_assigned_route" jsonb,
      "fallback_routes" jsonb,
      "output_modality" varchar NOT NULL DEFAULT 'text',
      "response_mode" varchar NOT NULL DEFAULT 'buffered',
      "updated_at" timestamp NOT NULL DEFAULT NOW()
    )
  `);
  await ds.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "IDX_specificity_assignments_agent_category"
      ON "specificity_assignments" ("agent_id", "category")
  `);
}
