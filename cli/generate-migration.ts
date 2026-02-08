import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import rawConfig from '../osel.config';
import { loadConfig } from '../src/config/loader';
import { generateMigrationSql } from '../src/db/schema-generator';

async function main(): Promise<void> {
  const config = loadConfig(rawConfig);
  const sql = generateMigrationSql(config);

  const currentDir = dirname(fileURLToPath(import.meta.url));
  const projectRoot = join(currentDir, '..');
  const migrationsDir = join(projectRoot, 'migrations');
  const outputPath = join(migrationsDir, '0001_init.sql');

  await mkdir(migrationsDir, { recursive: true });
  await writeFile(outputPath, sql, 'utf8');

  console.log(`Migration written to ${outputPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
