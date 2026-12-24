import { AutologStore, MemoryStorage } from '@open-autolog/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type Deps } from '../src/app';
import type { Config } from '../src/config';
import { openDatabase } from '../src/db';

const config: Config = {
  host: '127.0.0.1', port: 0, databaseFile: ':memory:', webDir: null,
  allowRegistration: false, trustProxy: false, corsOrigins: [], logLevel: 'silent',
};

type App = ReturnType<typeof buildApp>;
const apps: App[] = [];
function start(over: Partial<Config> = {}, deps: Deps = {}) {
  const app = buildApp({ ...config, ...over }, openDatabase(':memory:'), deps);
  apps.push(app);
  return app;
}
afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
});

async function register(app: App, username: string, password = 'correct horse') {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/register', payload: { username, password } });
  return { status: res.statusCode, body: res.json() as { token: string; user: { isAdmin: boolean }; error?: string } };
}

/** A store whose network calls go straight into the app. */
async function device(app: App, token: string, clock: { t: number }) {
  const fetchImpl = (async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    const res = await app.inject({ method: 'POST', url: new URL(url).pathname, headers: init.headers, payload: init.body });
    return { ok: res.statusCode < 400, status: res.statusCode, json: async () => res.json() };
  }) as unknown as typeof fetch;
  const store = new AutologStore(new MemoryStorage(), { now: () => clock.t++, fetch: fetchImpl });
  await store.init();
  store.attachServer({ baseUrl: 'http://server.test', token });
  return store;
}

describe('accounts', () => {
  it('lets the first account in as admin, then closes registration', async () => {
    const app = start();
    const first = await register(app, 'owner');
    expect(first.status).toBe(201);
    expect(first.body.user.isAdmin).toBe(true);
    expect((await register(app, 'second')).status).toBe(403);

    const info = (await app.inject({ url: '/api/v1/server-info' })).json();
    expect(info).toMatchObject({ name: 'open-autolog', apiVersion: 1, registrationOpen: false });
  });

  it('rejects wrong passwords, missing tokens and revoked tokens', async () => {
    const app = start();
    const { body } = await register(app, 'owner');
    const login = (password: string) => app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'owner', password } });
    expect((await login('nope nope nope')).statusCode).toBe(401);
    expect((await login('correct horse')).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/v1/me' })).statusCode).toBe(401);
    const auth = { authorization: 'Bearer ' + body.token };
    expect((await app.inject({ url: '/api/v1/me', headers: auth })).statusCode).toBe(200);
    await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: auth });
    expect((await app.inject({ url: '/api/v1/me', headers: auth })).statusCode).toBe(401);
  });
});

describe('sync', () => {
  it('carries a local-only device onto the server and across to a second device', async () => {
    const app = start();
    const { body } = await register(app, 'owner');
    const clock = { t: Date.now() };

    // Used offline first: the data exists before any server does.
    const phone = new AutologStore(new MemoryStorage(), { now: () => clock.t++ });
    await phone.init();
    const truck = phone.addVehicle({ name: 'Truck', plate: 'ABC 123' });
    phone.insert('complianceItems', {
      vehicleId: truck.id, kind: 'inspection', label: null, expiresOn: '2027-05-31', issuedOn: null,
      provider: null, reference: null, costCents: null, currency: null, notes: null, renewedFromId: null, supersededAt: null,
    });
    await phone.persist();

    const connected = await device(app, body.token, clock);
    connected.restoreBackup({ changes: phone.backup().data, skipped: 0 });
    await connected.sync();
    expect(connected.pendingCount()).toBe(0);

    const laptop = await device(app, body.token, clock);
    await laptop.sync();
    expect(laptop.vehicles().map((v) => v.plate)).toEqual(['ABC 123']);
    expect(laptop.all('complianceItems')).toHaveLength(1);

    // An edit on one device and a delete on the other both arrive.
    laptop.update('vehicles', truck.id, { name: 'Work truck' });
    await laptop.sync();
    await connected.sync();
    expect(connected.vehicles()[0]!.name).toBe('Work truck');
    connected.deleteVehicle(truck.id);
    await connected.sync();
    await laptop.sync();
    expect(laptop.vehicles()).toEqual([]);
    expect(laptop.all('complianceItems')).toEqual([]);
  });

  it('lets the later edit win and keeps the earlier one from overwriting it', async () => {
    const app = start();
    const { body } = await register(app, 'owner');
    const clock = { t: Date.now() };
    const a = await device(app, body.token, clock);
    const b = await device(app, body.token, clock);
    const v = a.addVehicle({ name: 'Car' });
    await a.sync();
    await b.sync();
    a.update('vehicles', v.id, { color: 'red' });
    b.update('vehicles', v.id, { color: 'blue' }); // later
    await b.sync();
    await a.sync();
    await b.sync();
    expect(a.get('vehicles', v.id)!.color).toBe('blue');
    expect(b.get('vehicles', v.id)!.color).toBe('blue');
  });

  it('keeps accounts apart', async () => {
    const app = start({ allowRegistration: true });
    const one = await register(app, 'one');
    const two = await register(app, 'two');
    expect(two.body.user.isAdmin).toBe(false);
    const clock = { t: Date.now() };
    const a = await device(app, one.body.token, clock);
    const b = await device(app, two.body.token, clock);
    const mine = a.addVehicle({ name: 'Mine' });
    await a.sync();
    await b.sync();
    expect(b.vehicles()).toEqual([]);

    // Writing a row under someone else's id creates the writer's own row; it never touches theirs.
    const forged = { ...mine, name: 'Taken over', updatedAt: mine.updatedAt + 10_000 };
    await app.inject({
      method: 'POST', url: '/api/v1/sync', headers: { authorization: 'Bearer ' + two.body.token },
      payload: { since: 0, changes: { vehicles: [forged] } },
    });
    await a.sync();
    expect(a.get('vehicles', mine.id)!.name).toBe('Mine');
  });

  it('refuses bad rows without failing the good ones', async () => {
    const app = start();
    const { body } = await register(app, 'owner');
    const now = Date.now();
    const good = {
      id: 'v1', createdAt: now, updatedAt: now, deletedAt: null, name: 'Car', year: null, make: null, model: null, trim: null,
      color: null, vin: null, plate: null, plateRegion: null, odometerUnit: 'mi', notes: null, archived: false, position: 0,
    };
    const res = await app.inject({
      method: 'POST', url: '/api/v1/sync', headers: { authorization: 'Bearer ' + body.token },
      payload: {
        since: 0,
        changes: {
          vehicles: [good, { ...good, id: 'v2', odometerUnit: 'furlongs' }, { ...good, id: 'v3', updatedAt: now + 3 * 86_400_000 }],
          complianceItems: [{ id: 'c1', expiresOn: 'next tuesday' }],
          madeUp: [{ id: 'x' }],
        },
      },
    });
    const out = res.json() as { changes: { vehicles: { id: string; archived: boolean }[] }; rejected: { id: string }[] };
    expect(res.statusCode).toBe(200);
    expect(out.changes.vehicles.map((v) => v.id)).toEqual(['v1']);
    expect(out.changes.vehicles[0]!.archived).toBe(false);
    expect(out.rejected.map((r) => r.id).sort()).toEqual(['c1', 'v2', 'v3']);
  });

  it('exports a backup the app can read back', async () => {
    const app = start();
    const { body } = await register(app, 'owner');
    const store = await device(app, body.token, { t: Date.now() });
    store.addVehicle({ name: 'Car' });
    await store.sync();
    const res = await app.inject({ url: '/api/v1/export/json', headers: { authorization: 'Bearer ' + body.token } });
    const backup = res.json() as { format: string; data: { vehicles: unknown[] } };
    expect(backup.format).toBe('open-autolog-backup');
    expect(backup.data.vehicles).toHaveLength(1);
  });
});

describe('VIN lookup', () => {
  const VIN = '1HGCM82633A004352';
  const nhtsa = (row: Record<string, string>) => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      return { ok: true, status: 200, json: async () => ({ Results: [row] }) };
    }) as unknown as typeof fetch;
    return { calls, fetchImpl };
  };

  it('needs a signed-in user and never forwards anything that is not a VIN', async () => {
    const up = nhtsa({ Make: 'HONDA', Model: 'Accord', ModelYear: '2003', Trim: 'EX-V6', ErrorCode: '0' });
    const app = start({}, { fetch: up.fetchImpl });
    const { body } = await register(app, 'owner');
    const auth = { authorization: 'Bearer ' + body.token };

    expect((await app.inject({ url: '/api/v1/vin/' + VIN })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/v1/vin/' + VIN, headers: { authorization: 'Bearer oa_wrong' } })).statusCode).toBe(401);
    for (const bad of ['short', '1HGCM82633AO04352', encodeURIComponent('../../etc/passwd'), encodeURIComponent('x?format=xml&a=1234567')]) {
      expect((await app.inject({ url: '/api/v1/vin/' + bad, headers: auth })).statusCode).toBe(400);
    }
    expect(up.calls).toEqual([]);

    const ok = await app.inject({ url: '/api/v1/vin/' + VIN.toLowerCase(), headers: auth });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ vin: VIN, year: 2003, make: 'Honda', model: 'Accord', trim: 'EX-V6', warning: null });
    expect(up.calls).toEqual(['https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/' + VIN + '?format=json']);
  });

  it('reports an unknown VIN and an unreachable service differently', async () => {
    const unknown = start({}, { fetch: nhtsa({ Make: '', Model: '', ModelYear: '', ErrorCode: '7' }).fetchImpl });
    const a = { authorization: 'Bearer ' + (await register(unknown, 'owner')).body.token };
    expect((await unknown.inject({ url: '/api/v1/vin/' + VIN, headers: a })).statusCode).toBe(404);

    const down = start({}, { fetch: (async () => { throw new Error('offline'); }) as unknown as typeof fetch });
    const b = { authorization: 'Bearer ' + (await register(down, 'owner')).body.token };
    const res = await down.inject({ url: '/api/v1/vin/' + VIN, headers: b });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toMatch(/Could not reach/);
  });

  it('keeps the web UI confined to this server', async () => {
    const app = start();
    const csp = (await app.inject({ url: '/api/v1/health' })).headers['content-security-policy'];
    expect(csp).toContain("connect-src 'self';");
    expect(csp).not.toContain('nhtsa');
  });
});
