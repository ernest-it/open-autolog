import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ATTACHMENT_MIME_TYPES, BACKUP_FORMAT, COLLECTION_NAMES, MAX_ATTACHMENT_BYTES, VinLookupError, decodeVin, syncRequestSchema } from '@open-autolog/shared';
import { z } from 'zod';
import { RateLimiter, createSession, hashPassword, userForToken, verifyPassword, type User } from './auth';
import type { Config } from './config';
import { openDatabase, type DB } from './db';
import { FILE_ID, FileStore } from './files';
import { allRows, applyChanges, pullChanges } from './sync';
import { VERSION } from './version';

export { VERSION };

declare module 'fastify' {
  interface FastifyRequest {
    user?: User & { sessionId: string };
  }
}

const credentials = z.object({
  username: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-zA-Z0-9_.@-]+$/, 'letters, digits and _ . @ - only'),
  password: z.string().min(8).max(256),
  deviceName: z.string().max(100).optional(),
});

/** Things tests replace: `fetch` is what the server uses to reach other services. */
export interface Deps {
  fetch?: typeof fetch;
}

export function buildApp(config: Config, db: DB = openDatabase(config.databaseFile), deps: Deps = {}) {
  const app = Fastify({
    logger: config.logLevel === 'silent' ? false : { level: config.logLevel },
    // Small default limit; the few authenticated routes that need large bodies
    // (sync, import) raise it per route. Authentication runs in onRequest, i.e.
    // before any body is read, so anonymous clients can't make us buffer 50 MB.
    bodyLimit: 1024 * 1024,
    trustProxy: config.trustProxy,
  });
  const LARGE_BODY = 50 * 1024 * 1024;
  const authLimiter = new RateLimiter(20, 15 * 60 * 1000);
  const vinLimiter = new RateLimiter(30, 10 * 60 * 1000);
  const files = new FileStore(db, config.filesDir, config.fileQuotaBytes);

  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'DENY');
    reply.header(
      'content-security-policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
        "connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    );
  });

  app.register(cors, { origin: config.corsOrigins.length ? config.corsOrigins : true, credentials: false });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: 'validation', issues: err.issues });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error(err);
    return reply.code(status).send({ error: status >= 500 ? 'internal error' : (err as Error).message });
  });

  const userCount = () => (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  const registrationOpen = () => config.allowRegistration || userCount() === 0;

  async function requireUser(req: FastifyRequest, reply: FastifyReply) {
    const h = req.headers.authorization;
    const token = h?.startsWith('Bearer ') ? h.slice(7) : undefined;
    const user = token ? userForToken(db, token) : undefined;
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    req.user = user;
  }

  // ---- public ---------------------------------------------------------------
  app.get('/api/v1/health', async () => ({ ok: true }));

  app.get('/api/v1/server-info', async () => ({
    name: 'open-autolog',
    version: VERSION,
    apiVersion: 1,
    registrationOpen: registrationOpen(),
    serverId: serverId(db),
  }));

  app.post('/api/v1/auth/register', async (req, reply) => {
    if (!authLimiter.allow(`reg:${req.ip}`)) return reply.code(429).send({ error: 'too many attempts' });
    if (!registrationOpen()) return reply.code(403).send({ error: 'registration is disabled on this server' });
    const body = credentials.parse(req.body);
    const passwordHash = await hashPassword(body.password);
    // Re-check everything synchronously after the (slow) hash so concurrent
    // sign-ups can't both become admin or slip in after registration closes.
    const result = db.transaction(() => {
      if (!registrationOpen()) return { status: 403 as const, error: 'registration is disabled on this server' };
      if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(body.username)) return { status: 409 as const, error: 'username already taken' };
      const id = crypto.randomUUID();
      const isAdmin = userCount() === 0 ? 1 : 0;
      db.prepare('INSERT INTO users (id, username, passwordHash, isAdmin, createdAt) VALUES (?, ?, ?, ?, ?)').run(
        id,
        body.username,
        passwordHash,
        isAdmin,
        Date.now(),
      );
      return { status: 201 as const, id, isAdmin };
    }).immediate();
    if (result.status !== 201) return reply.code(result.status).send({ error: result.error });
    const { token } = createSession(db, result.id, body.deviceName ?? 'unknown device');
    return reply.code(201).send({ token, user: { id: result.id, username: body.username, isAdmin: !!result.isAdmin } });
  });

  app.post('/api/v1/auth/login', async (req, reply) => {
    if (!authLimiter.allow(`login:${req.ip}`)) return reply.code(429).send({ error: 'too many attempts' });
    const body = credentials.extend({ password: z.string().min(1).max(256) }).parse(req.body);
    const u = db.prepare('SELECT id, username, passwordHash, isAdmin FROM users WHERE username = ?').get(body.username) as
      | { id: string; username: string; passwordHash: string; isAdmin: number }
      | undefined;
    // Always run a hash to keep timing similar for unknown users.
    const ok = u
      ? await verifyPassword(body.password, u.passwordHash)
      : (await hashPassword(body.password), false);
    if (!u || !ok) return reply.code(401).send({ error: 'invalid username or password' });
    const { token } = createSession(db, u.id, body.deviceName ?? 'unknown device');
    return { token, user: { id: u.id, username: u.username, isAdmin: !!u.isAdmin } };
  });

  // ---- authenticated --------------------------------------------------------
  app.register(async (r) => {
    r.addHook('onRequest', requireUser);

    r.get('/api/v1/me', async (req) => ({
      id: req.user!.id,
      username: req.user!.username,
      isAdmin: !!req.user!.isAdmin,
    }));

    r.post('/api/v1/auth/logout', async (req) => {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(req.user!.sessionId);
      return { ok: true };
    });

    r.post('/api/v1/auth/password', async (req, reply) => {
      const body = z.object({ currentPassword: z.string(), newPassword: z.string().min(8).max(256) }).parse(req.body);
      const u = db.prepare('SELECT passwordHash FROM users WHERE id = ?').get(req.user!.id) as { passwordHash: string };
      if (!(await verifyPassword(body.currentPassword, u.passwordHash)))
        return reply.code(401).send({ error: 'current password is wrong' });
      db.prepare('UPDATE users SET passwordHash = ? WHERE id = ?').run(await hashPassword(body.newPassword), req.user!.id);
      db.prepare('DELETE FROM sessions WHERE userId = ? AND id != ?').run(req.user!.id, req.user!.sessionId);
      return { ok: true };
    });

    r.get('/api/v1/sessions', async (req) =>
      (
        db.prepare('SELECT id, name, createdAt, lastUsedAt FROM sessions WHERE userId = ? ORDER BY lastUsedAt DESC').all(
          req.user!.id,
        ) as { id: string }[]
      ).map((s) => ({ ...s, current: s.id === req.user!.sessionId })),
    );

    r.delete<{ Params: { id: string } }>('/api/v1/sessions/:id', async (req) => {
      db.prepare('DELETE FROM sessions WHERE id = ? AND userId = ?').run(req.params.id, req.user!.id);
      return { ok: true };
    });

    /** Long-lived API token, e.g. for scripts or a home-assistant integration. */
    r.post('/api/v1/tokens', async (req) => {
      const body = z.object({ name: z.string().min(1).max(100) }).parse(req.body);
      return createSession(db, req.user!.id, `token: ${body.name}`);
    });

    r.post('/api/v1/sync', { bodyLimit: LARGE_BODY }, async (req) => {
      const body = syncRequestSchema.parse(req.body);
      const { rejected } = applyChanges(db, req.user!.id, body.changes);
      // A deleted photo or document takes its file with it.
      if (Array.isArray(body.changes.attachments) && body.changes.attachments.length) files.removeOrphans(req.user!.id);
      const pulled = pullChanges(db, req.user!.id, body.since);
      return { ...pulled, rejected };
    });

    // ---- files: the bytes of photos and documents ------------------------------
    // The attachments collection (synced like everything else) describes each file; these
    // routes carry the bytes under the same id. Ids are per account: one account can never
    // read, replace or delete another's file, even with the same id.
    r.addContentTypeParser(['application/octet-stream', ...ATTACHMENT_MIME_TYPES], { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

    r.put<{ Params: { id: string } }>('/api/v1/files/:id', { bodyLimit: MAX_ATTACHMENT_BYTES }, async (req, reply) => {
      if (!FILE_ID.test(req.params.id)) return reply.code(400).send({ error: 'bad file id' });
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) return reply.code(400).send({ error: 'send the file as the request body' });
      const stored = files.put(req.user!.id, req.params.id, req.body);
      if (stored === 'type') return reply.code(415).send({ error: 'Only PDF, JPEG and PNG files can be stored.' });
      if (stored === 'quota') return reply.code(507).send({ error: 'This account has no room left for files.' });
      return stored;
    });

    r.get<{ Params: { id: string } }>('/api/v1/files/:id', async (req, reply) => {
      const found = FILE_ID.test(req.params.id) ? files.read(req.user!.id, req.params.id) : undefined;
      if (!found) return reply.code(404).send({ error: 'not found' });
      // PDFs are only ever downloaded, never shown inside the page.
      const disposition = found.file.mimeType === 'application/pdf' ? 'attachment' : 'inline';
      return reply
        .header('content-type', found.file.mimeType)
        .header('content-disposition', `${disposition}; filename="${files.downloadName(req.user!.id, found.file)}"`)
        // Not kept by the browser: a deleted insurance card should not live on in its cache.
        .header('cache-control', 'private, no-store')
        .send(found.bytes);
    });

    r.delete<{ Params: { id: string } }>('/api/v1/files/:id', async (req, reply) => {
      if (!FILE_ID.test(req.params.id)) return reply.code(400).send({ error: 'bad file id' });
      files.remove(req.user!.id, req.params.id);
      return { ok: true };
    });

    /**
     * VIN lookup for the web UI, whose Content-Security-Policy only lets it talk to this
     * server. The VIN is checked here first, so this cannot be used to fetch anything else.
     */
    r.get<{ Params: { vin: string } }>('/api/v1/vin/:vin', async (req, reply) => {
      if (!vinLimiter.allow(`vin:${req.user!.id}`)) return reply.code(429).send({ error: 'Too many lookups. Try again in a few minutes.' });
      try {
        return await decodeVin(req.params.vin, { fetch: (deps.fetch ?? fetch) as never });
      } catch (e) {
        if (!(e instanceof VinLookupError)) throw e;
        return reply.code(e.kind === 'invalid' ? 400 : e.kind === 'notFound' ? 404 : 502).send({ error: e.message });
      }
    });

    /** Full JSON backup of everything the user owns (re-importable via /sync). */
    r.get('/api/v1/export/json', async (req, reply) => {
      const data: Record<string, unknown[]> = {};
      for (const c of COLLECTION_NAMES) data[c] = allRows(db, req.user!.id, c);
      return reply
        .header('content-disposition', `attachment; filename="open-autolog-${new Date().toISOString().slice(0, 10)}.json"`)
        .send({ format: BACKUP_FORMAT, version: 1, exportedAt: Date.now(), data });
    });

    /** Delete the account and all its data. Requires the password, not just a token. */
    r.delete('/api/v1/me', async (req, reply) => {
      const body = z.object({ password: z.string().min(1).max(256) }).parse(req.body ?? {});
      const u = db.prepare('SELECT passwordHash FROM users WHERE id = ?').get(req.user!.id) as { passwordHash: string };
      if (!(await verifyPassword(body.password, u.passwordHash))) return reply.code(401).send({ error: 'password is wrong' });
      db.prepare('DELETE FROM users WHERE id = ?').run(req.user!.id);
      files.removeUser(req.user!.id);
      return { ok: true };
    });
  });

  // ---- web UI ---------------------------------------------------------------
  if (config.webDir && fs.existsSync(path.join(config.webDir, 'index.html'))) {
    app.register(fastifyStatic, { root: path.resolve(config.webDir), wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'not found' });
    });
  }

  app.addHook('onClose', async () => db.close());
  return app;
}

function serverId(db: DB): string {
  const row = db.prepare(`SELECT value FROM meta WHERE key = 'serverId'`).get() as { value: string } | undefined;
  if (row) return row.value;
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO meta (key, value) VALUES ('serverId', ?)`).run(id);
  return id;
}
