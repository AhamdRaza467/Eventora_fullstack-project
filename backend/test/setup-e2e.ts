import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const envTestPath = path.resolve(process.cwd(), '.env.test');
if (fs.existsSync(envTestPath)) {
  dotenv.config({ path: envTestPath, override: true });
}
process.env.NODE_ENV = 'test';
