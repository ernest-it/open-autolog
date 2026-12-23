import path from 'node:path';

export interface Config {
  host: string;
  port: number;
  databaseFile: string;
  webDir: string | null;
  allowRegistration: boolean;
  trustProxy: boolean;
  corsOrigins: string[];
  logLevel: 'silent' | 'error' | 'warn' | 'info' | 'debug';
}

const bool = (v: string | undefined, d: boolean) => (v == null || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const dataDir = env.DATA_DIR ?? path.resolve('data');
  return {
    host: env.HOST ?? '0.0.0.0',
    port: Number(env.PORT ?? 8080),
    databaseFile: env.DATABASE_FILE ?? path.join(dataDir, 'open-autolog.db'),
    webDir: env.WEB_DIR ?? null,
    // The very first account can always be created (and becomes admin).
    allowRegistration: bool(env.ALLOW_REGISTRATION, false),
    trustProxy: bool(env.TRUST_PROXY, false),
    corsOrigins: (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    logLevel: (env.LOG_LEVEL as Config['logLevel']) ?? 'info',
  };
}
