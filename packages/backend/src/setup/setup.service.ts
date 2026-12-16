import { ConflictException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CreateAdminDto } from './dto/create-admin.dto';
import { SetupTokenService } from './setup-token.service';
import { isSignupValveOpen, runAsServerUserCreation } from '../auth/signup-policy';
import { getContainerHostAlias } from '../common/utils/container-host';
import { isEmailConfigured } from '../notifications/services/email-providers/send-email';
import { mcpAvailability } from '../auth/mcp-availability';
import { ADVISORY_LOCK_KEYS } from '../database/advisory-locks';

/**
 * Postgres advisory lock key reserved for the first-run setup wizard.
 */
const SETUP_ADVISORY_LOCK_KEY = ADVISORY_LOCK_KEYS.setup;

@Injectable()
export class SetupService {
  private readonly logger = new Logger(SetupService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly setupToken: SetupTokenService,
  ) {}

  /**
   * Returns the hostname the backend should use to reach host-installed
   * LLM servers. Inside Docker the container reaches the host via
   * `host.docker.internal`; under Podman it's `host.containers.internal`.
   * On a native install `localhost` resolves correctly.
   */
  getLocalLlmHost(): string {
    return getContainerHostAlias();
  }

  /**
   * Returns the list of social OAuth providers that have both
   * CLIENT_ID and CLIENT_SECRET configured in the environment.
   */
  getEnabledSocialProviders(): string[] {
    const providers: string[] = [];
    if (process.env['GOOGLE_CLIENT_ID'] && process.env['GOOGLE_CLIENT_SECRET'])
      providers.push('google');
    if (process.env['GITHUB_CLIENT_ID'] && process.env['GITHUB_CLIENT_SECRET'])
      providers.push('github');
    if (process.env['DISCORD_CLIENT_ID'] && process.env['DISCORD_CLIENT_SECRET'])
      providers.push('discord');
    return providers;
  }

  /**
   * Returns true when a transactional email provider is configured, meaning the
   * email-based password reset flow can actually deliver a link. The reset page
   * reads this to warn (and point to Change Password) instead of silently
   * pretending an email was sent on installs with no provider wired in.
   */
  isEmailConfigured(): boolean {
    return isEmailConfigured();
  }

  /**
   * Returns true when MCP is enabled for this install — the same decision the
   * boot made, not a liveness probe. MCP is left unregistered on installs
   * served over plain HTTP from a non-loopback host (the OAuth resource must
   * be HTTPS) and on installs that set `MCP_ENABLED=false`, so the dashboard
   * hides its setup page rather than handing out an endpoint that answers 404.
   */
  isMcpEnabled(): boolean {
    return mcpAvailability().enabled;
  }

  /**
   * True when the dashboard may offer self-service sign-up (#29): only after
   * the first admin exists, and only with the provisional
   * `THINKER_ALLOW_SIGNUP=true` valve. The first account always comes from the
   * setup wizard.
   */
  async isSignupEnabled(needsSetup?: boolean): Promise<boolean> {
    if (!isSignupValveOpen()) return false;
    return !(needsSetup ?? (await this.needsSetup()));
  }

  /**
   * Returns true when no Better Auth user exists yet. The login flow uses
   * this to redirect visitors to the setup wizard instead of showing the
   * login form on a fresh install.
   */
  async needsSetup(): Promise<boolean> {
    const rows = await this.dataSource.query<{ count: string }[]>(
      `SELECT COUNT(*) AS count FROM "user"`,
    );
    const count = Number(rows[0]?.count ?? 0);
    return count === 0;
  }

  /**
   * Creates the first admin user via Better Auth and marks them
   * `emailVerified = true` so they can log in immediately without an
   * email provider.
   *
   * Why not wrap this in `this.dataSource.transaction(...)`:
   * `auth.api.signUpEmail()` runs against Better Auth's own `pg.Pool`,
   * not the TypeORM connection. A TypeORM rollback after signUpEmail
   * succeeds would NOT undo the user insert, leaving the account
   * created but unverified and blocking subsequent retries with a 409.
   *
   * Instead we hold a session-level Postgres advisory lock (not
   * transaction-level) across the whole sequence so concurrent setup
   * attempts serialize, and we add a recovery branch: if the only
   * existing user is unverified and matches the DTO email, we treat the
   * previous attempt as partial and complete the verification step.
   *
   * With no user yet, the caller must present the one-time setup token
   * printed in the server log (#29). The user is created inside
   * `runAsServerUserCreation`, the only context in which Better Auth's
   * user-creation hook accepts the first account.
   */
  async createFirstAdmin(dto: CreateAdminDto): Promise<void> {
    // Better Auth stores emails lowercased; every lookup below must match it,
    // or the first account ends up neither verified nor instance admin.
    const email = dto.email.trim().toLowerCase();
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    try {
      await queryRunner.query(`SELECT pg_advisory_lock($1)`, [SETUP_ADVISORY_LOCK_KEY]);
      try {
        const rows = (await queryRunner.query(`SELECT COUNT(*) AS count FROM "user"`)) as Array<{
          count: string;
        }>;
        const count = Number(rows[0]?.count ?? 0);

        if (count > 0) {
          // Recovery branch: a previous attempt may have created the user
          // but crashed before setting emailVerified or is_instance_admin.
          // If there's exactly one user matching the DTO email that is still
          // unverified or lacks instance-admin status, finish both steps
          // instead of returning 409.
          if (count === 1) {
            const incomplete = (await queryRunner.query(
              `SELECT u.email
                 FROM "user" u
                 LEFT JOIN user_profiles p ON p.user_id = u.id
                WHERE lower(u.email) = $1
                  AND (u."emailVerified" = false OR COALESCE(p.is_instance_admin, false) = false)`,
              [email],
            )) as Array<{ email: string }>;
            if (incomplete.length === 1) {
              // Completing a half-created admin is still setup: it needs the
              // token too, or anyone knowing the email could finish it.
              this.assertSetupToken(dto.setupToken);
              await queryRunner.query(
                `UPDATE "user" SET "emailVerified" = true WHERE lower(email) = $1`,
                [email],
              );
              await queryRunner.query(
                `INSERT INTO user_profiles (user_id, is_instance_admin)
                 SELECT id, true FROM "user" WHERE lower(email) = $1
                 ON CONFLICT (user_id) DO UPDATE SET is_instance_admin = true`,
                [email],
              );
              this.setupToken.consume();
              this.logger.log(
                `First-run setup recovery — completed verification and instance-admin promotion for ${email}`,
              );
              return;
            }
          }
          throw new ConflictException('Setup already completed — an admin user exists');
        }

        this.assertSetupToken(dto.setupToken);

        // Lazy-require so jest unit and e2e tests that don't exercise
        // this path don't have to load Better Auth's ESM bundle.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { auth } = require('../auth/auth.instance');
        await runAsServerUserCreation(() =>
          auth.api.signUpEmail({
            body: {
              email,
              password: dto.password,
              name: dto.name,
            },
          }),
        );
        this.setupToken.consume();

        await queryRunner.query(
          `UPDATE "user" SET "emailVerified" = true WHERE lower(email) = $1`,
          [email],
        );
        // The first account is the instance administrator (ADR 0006).
        await queryRunner.query(
          `INSERT INTO user_profiles (user_id, is_instance_admin)
           SELECT id, true FROM "user" WHERE lower(email) = $1
           ON CONFLICT (user_id) DO UPDATE SET is_instance_admin = true`,
          [email],
        );

        this.logger.log(`First-run setup complete — admin user created: ${email}`);
      } finally {
        await queryRunner.query(`SELECT pg_advisory_unlock($1)`, [SETUP_ADVISORY_LOCK_KEY]);
      }
    } finally {
      await queryRunner.release();
    }
  }

  private assertSetupToken(token: string | undefined): void {
    if (this.setupToken.verify(token)) return;
    // No token pending (wiped database, or a recovery after a restart):
    // print one now so the operator can retry.
    this.setupToken.ensureIssued();
    throw new ForbiddenException(
      'Invalid or missing setup token. Find the one-time token in the server log ' +
        '(for example `docker compose logs thinker`).',
    );
  }
}
