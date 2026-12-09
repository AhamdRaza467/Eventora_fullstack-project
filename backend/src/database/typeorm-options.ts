import { fileURLToPath } from 'node:url';
import { type DataSourceOptions } from 'typeorm';

export interface TypeOrmBuildOptions {
  forCli?: boolean;
}

export function buildTypeOrmOptions(
  url: string,
  nodeEnv: string = process.env.NODE_ENV ?? 'development',
  options: TypeOrmBuildOptions = {},
): DataSourceOptions {
  const forCli = options.forCli ?? false;

  return {
    type: 'postgres',
    url,
    synchronize: false,
    uuidExtension: 'pgcrypto',
    installExtensions: false,
    entities: forCli
      ? [fileURLToPath(new URL('../**/*.entity.{ts,js}', import.meta.url))]
      : [],
    migrations: forCli
      ? [fileURLToPath(new URL('./migrations/*.{ts,js}', import.meta.url))]
      : [],
    migrationsTableName: 'typeorm_migrations',
    logging: nodeEnv === 'development' ? ['error', 'warn', 'migration'] : ['error'],
    extra: {
      max: 10,
    },
  };
}
