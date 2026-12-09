import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { timestampType } from '../common/utils/postgres-sql';

/**
 * Proxy requests refused before a key resolved to a harness (M001, M002,
 * M003, M005, M006; #769). They have no tenant, so they live here, apart
 * from `requests`, visible to the instance administrator only. Repeats are
 * aggregated per hour, origin IP, key fingerprint and error code
 * (`request_count`); past the per-origin row limit they fold into one
 * `overflow` row. Kept for THINKER_INVALID_KEY_RETENTION_HOURS.
 */
@Entity('invalid_key_requests')
@Index(
  'UQ_invalid_key_requests_bucket',
  ['window_start', 'client_ip', 'key_fingerprint', 'error_code'],
  {
    unique: true,
  },
)
@Index('IDX_invalid_key_requests_last_seen', ['last_seen_at'])
export class InvalidKeyRequest {
  @PrimaryColumn('varchar', { length: 36 })
  id!: string;

  @Column(timestampType())
  window_start!: string;

  @Column(timestampType())
  first_seen_at!: string;

  @Column(timestampType())
  last_seen_at!: string;

  @Column('varchar', { length: 64, default: '' })
  client_ip!: string;

  /** Keyed hash of the presented token, '' when none; never the token. */
  @Column('varchar', { length: 32, default: '' })
  key_fingerprint!: string;

  /** `missing`, `thinker` (thk_ prefix), `other` or `overflow`. */
  @Column('varchar', { length: 16 })
  key_kind!: string;

  @Column('varchar', { length: 8 })
  error_code!: string;

  @Column('integer', { default: 1 })
  request_count!: number;

  @Column('varchar', { length: 10, nullable: true, default: null })
  method!: string | null;

  @Column('varchar', { length: 200, nullable: true, default: null })
  path!: string | null;

  @Column('varchar', { length: 200, nullable: true, default: null })
  user_agent!: string | null;
}
