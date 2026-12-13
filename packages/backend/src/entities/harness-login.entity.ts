import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A harness login waiting for its browser half: a device code (RFC 8628) or an
 * authorization code (PKCE). Short-lived, deleted when the key is handed over.
 */
@Entity('harness_logins')
export class HarnessLogin {
  @PrimaryColumn('varchar')
  id!: string;

  @Column('varchar')
  client!: string;

  @Column('varchar')
  status!: 'pending' | 'approved' | 'denied';

  /** SHA-256 of the device or authorization code. */
  @Index('IDX_harness_logins_code', { unique: true })
  @Column('varchar')
  code_hash!: string;

  /** What the person types; null on an authorization code. */
  @Index('IDX_harness_logins_user_code', { unique: true })
  @Column('varchar', { nullable: true })
  user_code!: string | null;

  @Column('varchar', { nullable: true })
  code_challenge!: string | null;

  @Column('varchar', { nullable: true })
  redirect_uri!: string | null;

  @Column('varchar', { nullable: true })
  agent_id!: string | null;

  @Column('varchar', { nullable: true })
  approved_by!: string | null;

  @Column('timestamptz')
  expires_at!: Date;
}
