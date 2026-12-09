import pg from 'pg';

export async function createElevatedTestClient(): Promise<pg.Client> {
  const migrationUrl = process.env.DATABASE_MIGRATION_URL ?? '';
  if (!migrationUrl) {
    throw new Error('DATABASE_MIGRATION_URL must be set in .env.test for test cleanup.');
  }

  const client = new pg.Client({
    connectionString: migrationUrl,
    connectionTimeoutMillis: 5000,
  });
  await client.connect();

  const res = await client.query<{ db: string; usr: string }>(
    'SELECT current_database() AS db, current_user AS usr',
  );
  const row = res.rows[0];
  if (row?.db !== 'eventora_test') {
    await client.end().catch(() => undefined);
    throw new Error(
      `Refusing destructive test operation outside eventora_test (connected to "${row?.db ?? 'unknown'}")`,
    );
  }

  return client;
}

export async function deleteTestUsersByEmailPrefix(
  client: pg.Client,
  emailPrefix: string,
): Promise<void> {
  const check = await client.query<{ db: string }>(
    'SELECT current_database() AS db',
  );
  if (check.rows[0]?.db !== 'eventora_test') {
    throw new Error('Safety check failed: current_database() is not eventora_test.');
  }
  await client.query('DELETE FROM public.users WHERE email LIKE $1', [
    `${emailPrefix}%`,
  ]);
}
