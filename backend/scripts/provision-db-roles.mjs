import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

const args = new Set(process.argv.slice(2));
const rolesOnly = args.has('--roles-only');
const applyEnv = args.has('--apply-env');

if (rolesOnly === applyEnv) {
  console.error('Usage: node scripts/provision-db-roles.mjs <--roles-only | --apply-env>');
  process.exit(1);
}

const backendDir = process.cwd();
const devEnvPath = path.resolve(backendDir, '.env');
const testEnvPath = path.resolve(backendDir, '.env.test');

function readEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required environment file: ${path.basename(filePath)}`);
  }
  return fs.readFileSync(filePath, 'utf8');
}

function getSuperuserUrl() {
  if (process.env.PG_SUPERUSER_URL) {
    return process.env.PG_SUPERUSER_URL;
  }
  const devParsed = dotenv.parse(readEnvFile(devEnvPath));
  const candidate = devParsed.DATABASE_MIGRATION_URL || devParsed.DATABASE_URL || '';
  if (!candidate) {
    throw new Error('No database URL found in .env and PG_SUPERUSER_URL is not set.');
  }
  const parsedUrl = new URL(candidate);
  if (parsedUrl.username !== 'postgres') {
    throw new Error(
      'PG_SUPERUSER_URL is required when .env no longer uses the postgres superuser.',
    );
  }
  return candidate;
}

function buildDbUrl(baseUrl, username, password, dbName) {
  const url = new URL(baseUrl);
  url.username = username;
  url.password = password;
  url.pathname = `/${dbName}`;
  return url.toString();
}

function generateSafeSecretHex() {
  const secret = crypto.randomBytes(24).toString('hex');
  if (!/^[0-9a-f]{48}$/.test(secret)) {
    throw new Error('Generated password failed format check.');
  }
  return secret;
}

function replaceDatabaseUrls(content, appUrl, ownerUrl) {
  const hasApp = /^DATABASE_URL=[^\r\n]*/m.test(content);
  const hasMig = /^DATABASE_MIGRATION_URL=[^\r\n]*/m.test(content);
  if (!hasApp || !hasMig) {
    throw new Error('Target env file is missing DATABASE_URL or DATABASE_MIGRATION_URL.');
  }
  let next = content.replace(/^DATABASE_URL=[^\r\n]*/m, `DATABASE_URL=${appUrl}`);
  next = next.replace(/^DATABASE_MIGRATION_URL=[^\r\n]*/m, `DATABASE_MIGRATION_URL=${ownerUrl}`);
  return next;
}

function writeAtomicUtf8NoBom(targetPath, content) {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const tempPath = path.join(dir, `.${base}.tmp.${process.pid}.${Date.now()}`);
  fs.writeFileSync(tempPath, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempPath, targetPath);
}

async function applyRoleDefinitions(superuserUrl, ownerPassword, appPassword) {
  const adminUrl = buildDbUrl(superuserUrl, new URL(superuserUrl).username, new URL(superuserUrl).password, 'postgres');
  const client = new pg.Client({ connectionString: adminUrl, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    const roleCheck = await client.query(
      'SELECT rolsuper FROM pg_roles WHERE rolname = current_user',
    );
    if (!roleCheck.rows[0]?.rolsuper) {
      throw new Error('Connected role must be a PostgreSQL superuser to provision roles.');
    }

    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eventora_owner') THEN
          CREATE ROLE eventora_owner WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${ownerPassword}';
        ELSE
          ALTER ROLE eventora_owner WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${ownerPassword}';
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eventora_app') THEN
          CREATE ROLE eventora_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${appPassword}';
        ELSE
          ALTER ROLE eventora_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${appPassword}';
        END IF;
      END $$;
    `);

    await client.query(`ALTER ROLE eventora_app SET statement_timeout = '10s'`);
    await client.query(`ALTER ROLE eventora_app SET lock_timeout = '5s'`);
    await client.query(`ALTER ROLE eventora_app SET idle_in_transaction_session_timeout = '30s'`);

    await client.query(`ALTER DATABASE eventora OWNER TO eventora_owner`);
    await client.query(`ALTER DATABASE eventora_test OWNER TO eventora_owner`);
  } finally {
    await client.end();
  }
}

async function applyDatabasePermissions(superuserUrl, dbName) {
  const parsed = new URL(superuserUrl);
  const dbUrl = buildDbUrl(superuserUrl, parsed.username, parsed.password, dbName);
  const client = new pg.Client({ connectionString: dbUrl, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(`ALTER TABLE public.typeorm_migrations OWNER TO eventora_owner`);
    await client.query(`ALTER SEQUENCE public.typeorm_migrations_id_seq OWNER TO eventora_owner`);
    await client.query(`ALTER TABLE public.users OWNER TO eventora_owner`);
    await client.query(`ALTER TABLE public.email_otps OWNER TO eventora_owner`);
    await client.query(`ALTER TABLE public.refresh_sessions OWNER TO eventora_owner`);
    await client.query(`ALTER FUNCTION public.fn_set_updated_at() OWNER TO eventora_owner`);
    await client.query(`ALTER FUNCTION public.fn_guard_status_transition() OWNER TO eventora_owner`);

    await client.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE ${dbName} TO eventora_owner, eventora_app`);
    await client.query(`GRANT USAGE, CREATE ON SCHEMA public TO eventora_owner`);
    await client.query(`GRANT USAGE ON SCHEMA public TO eventora_app`);

    await client.query(`GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO eventora_app`);
    await client.query(`REVOKE INSERT, UPDATE, DELETE ON TABLE public.typeorm_migrations FROM eventora_app`);
    await client.query(`GRANT DELETE ON TABLE public.email_otps, public.refresh_sessions TO eventora_app`);

    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO eventora_app`);
    await client.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO eventora_app`);

    await client.query(`
      ALTER DEFAULT PRIVILEGES FOR ROLE eventora_owner IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE ON TABLES TO eventora_app
    `);
    await client.query(`
      ALTER DEFAULT PRIVILEGES FOR ROLE eventora_owner IN SCHEMA public
      GRANT USAGE, SELECT ON SEQUENCES TO eventora_app
    `);
    await client.query(`
      ALTER DEFAULT PRIVILEGES FOR ROLE eventora_owner IN SCHEMA public
      GRANT EXECUTE ON FUNCTIONS TO eventora_app
    `);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}

async function verifyPermissionsOnTestDb(superuserUrl, ownerPassword, appPassword) {
  const testOwnerUrl = buildDbUrl(superuserUrl, 'eventora_owner', ownerPassword, 'eventora_test');
  const testAppUrl = buildDbUrl(superuserUrl, 'eventora_app', appPassword, 'eventora_test');

  const ownerClient = new pg.Client({ connectionString: testOwnerUrl, connectionTimeoutMillis: 5000 });
  const appClient = new pg.Client({ connectionString: testAppUrl, connectionTimeoutMillis: 5000 });

  await ownerClient.connect();
  await appClient.connect();

  try {
    const dbCheck = await appClient.query(
      'SELECT current_database() AS db, current_user AS usr',
    );
    if (dbCheck.rows[0]?.db !== 'eventora_test' || dbCheck.rows[0]?.usr !== 'eventora_app') {
      throw new Error('Unexpected role or database identity during Stage 1 verification.');
    }

    const timeouts = await appClient.query(`
      SELECT
        current_setting('statement_timeout') AS st,
        current_setting('lock_timeout') AS lt,
        current_setting('idle_in_transaction_session_timeout') AS it
    `);
    const t = timeouts.rows[0];
    if (t.st !== '10s' || t.lt !== '5s' || t.it !== '30s') {
      throw new Error(`Unexpected eventora_app timeouts: ${JSON.stringify(t)}`);
    }

    const schemaPrivs = await appClient.query(`
      SELECT
        has_schema_privilege('eventora_app', 'public', 'USAGE') AS has_usage,
        has_schema_privilege('eventora_app', 'public', 'CREATE') AS has_create
    `);
    if (!schemaPrivs.rows[0].has_usage || schemaPrivs.rows[0].has_create) {
      throw new Error(`Unexpected schema privileges: ${JSON.stringify(schemaPrivs.rows[0])}`);
    }

    // Verify eventora_app cannot CREATE TABLE, DELETE FROM users, or INSERT into typeorm_migrations
    for (const [label, sql] of [
      ['DDL CREATE TABLE', 'CREATE TABLE public._priv_probe (id int)'],
      ['DELETE FROM users', 'DELETE FROM public.users WHERE id = gen_random_uuid()'],
      ['INSERT typeorm_migrations', "INSERT INTO public.typeorm_migrations (timestamp, name) VALUES (1, 'x')"],
    ]) {
      let rejected = false;
      try {
        await appClient.query(sql);
      } catch (err) {
        if (err && err.code === '42501') {
          rejected = true;
        } else {
          throw err;
        }
      }
      if (!rejected) {
        throw new Error(`Expected 42501 insufficient_privilege for ${label}`);
      }
    }

    // Verify existing sequence USAGE/SELECT privilege on typeorm_migrations_id_seq
    const seqPriv = await appClient.query(`
      SELECT
        has_sequence_privilege('eventora_app', 'public.typeorm_migrations_id_seq', 'USAGE') AS has_usage,
        has_sequence_privilege('eventora_app', 'public.typeorm_migrations_id_seq', 'SELECT') AS has_select
    `);
    if (!seqPriv.rows[0].has_usage || !seqPriv.rows[0].has_select) {
      throw new Error('eventora_app lacks USAGE/SELECT on typeorm_migrations_id_seq');
    }

    // Verify ALTER DEFAULT PRIVILEGES for future sequence-backed tables created by eventora_owner
    await ownerClient.query(`
      CREATE TABLE public._stage1_seq_probe (
        id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        label text NOT NULL
      )
    `);
    try {
      const ins = await appClient.query(
        "INSERT INTO public._stage1_seq_probe (label) VALUES ('ok') RETURNING id, label",
      );
      if (ins.rows[0]?.id !== 1 || ins.rows[0]?.label !== 'ok') {
        throw new Error('Sequence-backed insert by eventora_app failed.');
      }
    } finally {
      await ownerClient.query('DROP TABLE IF EXISTS public._stage1_seq_probe');
    }

    console.log('[OK] Stage 1 verification passed on eventora_test:', {
      appUser: dbCheck.rows[0].usr,
      timeouts: t,
      schemaUsage: true,
      schemaCreate: false,
      blockedDdlDeleteMigrationWrite: true,
      existingSequenceAccess: true,
      futureSequenceDefaultPrivInsert: true,
    });
  } finally {
    await appClient.end().catch(() => undefined);
    await ownerClient.end().catch(() => undefined);
  }
}

async function main() {
  const superuserUrl = getSuperuserUrl();
  const ownerPassword = generateSafeSecretHex();
  const appPassword = generateSafeSecretHex();

  let devOriginal;
  let testOriginal;
  let nextDev;
  let nextTest;
  let devBackupPath;
  let testBackupPath;

  if (applyEnv) {
    devOriginal = readEnvFile(devEnvPath);
    testOriginal = readEnvFile(testEnvPath);
    nextDev = replaceDatabaseUrls(
      devOriginal,
      buildDbUrl(superuserUrl, 'eventora_app', appPassword, 'eventora'),
      buildDbUrl(superuserUrl, 'eventora_owner', ownerPassword, 'eventora'),
    );
    nextTest = replaceDatabaseUrls(
      testOriginal,
      buildDbUrl(superuserUrl, 'eventora_app', appPassword, 'eventora_test'),
      buildDbUrl(superuserUrl, 'eventora_owner', ownerPassword, 'eventora_test'),
    );

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    devBackupPath = `${devEnvPath}.bak.${timestamp}`;
    testBackupPath = `${testEnvPath}.bak.${timestamp}`;
    fs.writeFileSync(devBackupPath, devOriginal, { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(testBackupPath, testOriginal, { encoding: 'utf8', mode: 0o600 });
  }

  await applyRoleDefinitions(superuserUrl, ownerPassword, appPassword);
  console.log('[OK] Created/updated roles eventora_owner and eventora_app with session timeouts.');

  await applyDatabasePermissions(superuserUrl, 'eventora');
  console.log('[OK] Applied ownership, M11 grants, and sequence/default privileges on eventora.');

  await applyDatabasePermissions(superuserUrl, 'eventora_test');
  console.log('[OK] Applied ownership, M11 grants, and sequence/default privileges on eventora_test.');

  await verifyPermissionsOnTestDb(superuserUrl, ownerPassword, appPassword);

  if (rolesOnly) {
    console.log('[OK] --roles-only complete: .env and .env.test left untouched.');
    return;
  }

  try {
    writeAtomicUtf8NoBom(devEnvPath, nextDev);
    writeAtomicUtf8NoBom(testEnvPath, nextTest);
    console.log(
      `[OK] Atomically updated .env and .env.test (backups: ${path.basename(devBackupPath)}, ${path.basename(testBackupPath)}).`,
    );
  } catch (err) {
    writeAtomicUtf8NoBom(devEnvPath, devOriginal);
    writeAtomicUtf8NoBom(testEnvPath, testOriginal);
    throw err;
  }
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : 'Unknown provisioning error';
  console.error(`[ERROR] ${msg}`);
  process.exit(1);
});
