import 'dotenv/config';
import { DataSource } from 'typeorm';
import { buildTypeOrmOptions } from './typeorm-options.js';

const migrationUrl =
  process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL ?? '';

export const AppDataSource = new DataSource(
  buildTypeOrmOptions(migrationUrl, process.env.NODE_ENV ?? 'development', {
    forCli: true,
  }),
);
