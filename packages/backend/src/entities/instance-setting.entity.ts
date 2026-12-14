import { Column, Entity, PrimaryColumn } from 'typeorm';
import { timestampDefault, timestampType } from '../common/utils/postgres-sql';

/**
 * Instance-wide settings edited by the instance administrator in the
 * dashboard (#764, #769). One row per setting; a missing row means the
 * environment default applies. Never holds tenant data.
 */
@Entity('instance_settings')
export class InstanceSetting {
  @PrimaryColumn('varchar', { length: 100 })
  key!: string;

  @Column('jsonb')
  value!: unknown;

  @Column('varchar', { nullable: true, default: null })
  updated_by!: string | null;

  @Column(timestampType(), { default: timestampDefault() })
  updated_at!: string;
}
