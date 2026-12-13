import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * State clients refer to by id (ADR 0021): stored Responses answers, stored
 * chat completions and async jobs (`stored_responses`), conversations, and the
 * connection that owns each uploaded file. Everything belongs to one harness
 * and goes away with it.
 */
export class GatewayState1807400000000 implements MigrationInterface {
  name = 'GatewayState1807400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "stored_responses" (
        "id" varchar PRIMARY KEY,
        "tenant_id" varchar NOT NULL,
        "agent_id" varchar NOT NULL REFERENCES "agents" ("id") ON DELETE CASCADE,
        "kind" varchar NOT NULL,
        "status" varchar NOT NULL,
        "model" varchar NULL,
        "previous_response_id" varchar NULL,
        "conversation_id" varchar NULL,
        "background" boolean NOT NULL DEFAULT false,
        "metadata" jsonb NULL,
        "input" jsonb NULL,
        "response" jsonb NULL,
        "item_ids" text[] NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_stored_responses_agent"
        ON "stored_responses" ("agent_id", "kind", "created_at")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_stored_responses_item_ids"
        ON "stored_responses" USING gin ("item_ids")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_stored_responses_running"
        ON "stored_responses" ("updated_at") WHERE "status" IN ('queued', 'in_progress')
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "gateway_conversations" (
        "id" varchar PRIMARY KEY,
        "tenant_id" varchar NOT NULL,
        "agent_id" varchar NOT NULL REFERENCES "agents" ("id") ON DELETE CASCADE,
        "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_gateway_conversations_agent"
        ON "gateway_conversations" ("agent_id")
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "gateway_conversation_items" (
        "seq" bigserial PRIMARY KEY,
        "id" varchar NOT NULL,
        "conversation_id" varchar NOT NULL
          REFERENCES "gateway_conversations" ("id") ON DELETE CASCADE,
        "item" jsonb NOT NULL
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_gateway_conversation_items_conversation"
        ON "gateway_conversation_items" ("conversation_id", "seq")
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "gateway_files" (
        "id" varchar NOT NULL,
        "agent_id" varchar NOT NULL REFERENCES "agents" ("id") ON DELETE CASCADE,
        "tenant_id" varchar NOT NULL,
        "provider" varchar NOT NULL,
        "key_label" varchar NULL,
        "filename" varchar NULL,
        "purpose" varchar NULL,
        "bytes" bigint NULL,
        "mime_type" varchar NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_gateway_files" PRIMARY KEY ("id", "agent_id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_gateway_files_agent"
        ON "gateway_files" ("agent_id", "created_at")
    `);
    await queryRunner.query(
      `ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "compaction_model" varchar NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "agents" DROP COLUMN IF EXISTS "compaction_model"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gateway_files"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gateway_conversation_items"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gateway_conversations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "stored_responses"`);
  }
}
