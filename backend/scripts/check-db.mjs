import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

const targets = [
  {
    label: 'development runtime',
    file: '.env',
    key: 'DATABASE_URL',
    expectedDb: 'eventora',
    expectedUser: 'eventora_app',
  },
  {
    label: 'development migration',
    file: '.env',
    key: 'DATABASE_MIGRATION_URL',
    expectedDb: 'eventora',
    expectedUser: 'eventora_owner',
  },
  {
    label: 'test runtime',
    file: '.env.test',
    key: 'DATABASE_URL',
    expectedDb: 'eventora_test',
    expectedUser: 'eventora_app',
  },
  {
    label: 'test migration',
    file: '.env.test',
    key: 'DATABASE_MIGRATION_URL',
    expectedDb: 'eventora_test',
    expectedUser: 'eventora_owner',
  },
];

let allOk = true;

for (const target of targets) {
  const fullPath = path.resolve(process.cwd(), target.file);
  if (!fs.existsSync(fullPath)) {
    console.log(`[MISSING] ${target.label}: ${target.file} not found`);
    allOk = false;
    continue;
  }

  const parsed = dotenv.parse(fs.readFileSync(fullPath, 'utf8'));
  const dbUrl = parsed[target.key] ?? '';
  if (!dbUrl || dbUrl.includes(':CHANGE_ME@')) {
    console.log(
      `[PENDING] ${target.label}: ${target.key} still contains placeholder password in ${target.file}`,
    );
    allOk = false;
    continue;
  }

  const client = new pg.Client({ connectionString: dbUrl, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    const res = await client.query(
      'SELECT current_database() AS db, current_user AS usr, version() AS ver',
    );
    const row = res.rows[0];
    const pgShort = String(row.ver).split(',')[0];
    const dbOk = row.db === target.expectedDb;
    const usrOk = row.usr === target.expectedUser;
    if (!dbOk || !usrOk) {
      console.log(
        `[MISMATCH] ${target.label}: connected to "${row.db}" as "${row.usr}", expected "${target.expectedDb}" as "${target.expectedUser}"`,
      );
      allOk = false;
    } else {
      console.log(
        `[OK] ${target.label} (${target.key}): connected to "${row.db}" as "${row.usr}" (${pgShort})`,
      );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.log(`[ERROR] ${target.label}: ${message}`);
    allOk = false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

process.exit(allOk ? 0 : 1);
