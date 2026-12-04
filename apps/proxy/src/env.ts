import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Loads variables from the workspace `.env` when the process is started
 * outside Docker. Existing environment variables always win.
 */
export function loadEnv(file = '.env'): void {
  const envPath = resolve(process.cwd(), file);

  if (!existsSync(envPath) || typeof process.loadEnvFile !== 'function') {
    return;
  }

  try {
    process.loadEnvFile(envPath);
  } catch (error) {
    console.warn(
      `Не удалось прочитать ${envPath}: ${(error as Error).message}`
    );
  }
}
