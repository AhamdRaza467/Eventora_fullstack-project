import bcrypt from 'bcrypt';
import pg from 'pg';

const BCRYPT_ROUNDS = 12;

function requireEnv(name) {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

async function main() {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.ALLOW_PRODUCTION_SEED !== 'true'
  ) {
    throw new Error(
      'Refusing to seed Super Admin in production without ALLOW_PRODUCTION_SEED=true.',
    );
  }

  const databaseUrl = requireEnv('DATABASE_URL');
  const email = requireEnv('SEED_SUPER_ADMIN_EMAIL').toLowerCase();
  const password = requireEnv('SEED_SUPER_ADMIN_PASSWORD');
  const name = process.env.SEED_SUPER_ADMIN_NAME?.trim() || 'Platform Super Admin';

  const passwordBytes = Buffer.byteLength(password, 'utf8');
  if (passwordBytes < 8 || passwordBytes > 72) {
    throw new Error(
      'SEED_SUPER_ADMIN_PASSWORD must be between 8 and 72 UTF-8 bytes.',
    );
  }

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await client.query('BEGIN');
    const existingRes = await client.query(
      `SELECT id, name, email, status, is_super_admin
         FROM public.users
        WHERE email = $1
        FOR UPDATE`,
      [email],
    );

    const existing = existingRes.rows[0];
    if (existing) {
      await client.query(
        `UPDATE public.users
            SET status = 'ACTIVE',
                is_super_admin = true
          WHERE id = $1`,
        [existing.id],
      );
      await client.query('COMMIT');
      console.log(
        `Updated existing user ${existing.email} (${existing.id}) as ACTIVE SUPER_ADMIN without overwriting password or profile.`,
      );
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const insertedRes = await client.query(
      `INSERT INTO public.users (name, email, password_hash, status, is_super_admin)
       VALUES ($1, $2, $3, 'ACTIVE', true)
       RETURNING id, email`,
      [name, email, passwordHash],
    );
    await client.query('COMMIT');
    const created = insertedRes.rows[0];
    console.log(
      `Seeded SUPER_ADMIN user ${created.email} (${created.id}).`,
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
