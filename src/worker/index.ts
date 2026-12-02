import { DurableObject } from 'cloudflare:workers';
import { Hono } from 'hono';
import { advance, diveBatchSize, diveFrameMs, hash, newDive, rewardSteps, type Dive } from '../game/simulation';

type Bindings = {
  BALAGAN: Fetcher;
  BALAGAN_WALLET: Fetcher;
  RUNS: DurableObjectNamespace<DiveRoom>;
};
type User = { id: string; username: string };
type Run = {
  id: string; dive: Dive; clock: number; paid: number; earned?: number; finished: boolean;
};
const game = 'echo-deep';
const hub = 'https://balagan.live';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sessionCookie = '__Host-balagan';
const pendingCookie = '__Host-echo-handoff';
const cookieAttrs = '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=';
const encoder = new TextEncoder();
const hex = (arr: Uint8Array) => Array.from(arr, x => x.toString(16).padStart(2, '0')).join('');
const random = (size: number) => hex(crypto.getRandomValues(new Uint8Array(size)));
const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store' },
});

function cookie(request: Request, name: string) {
  return request.headers.get('Cookie')?.split(/;\s*/).find(v => v.startsWith(name + '='))?.slice(name.length + 1);
}

function redirect(location: string, ...cookies: string[]) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers });
}

function hubRequest(env: Bindings, path: string, options: RequestInit) {
  return env.BALAGAN.fetch(new Request(hub + path, options));
}

async function userFor(env: Bindings, request: Request) {
  const token = cookie(request, sessionCookie);
  if (!token || token.length > 2048) return null;
  const response = await hubRequest(env, '/api/session', {
    headers: { 'X-Balagan-Game': game, Authorization: 'Bearer ' + token },
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('Session unavailable');
  return response.json<User>();
}

function wallet(env: Bindings, path: string, data: object) {
  return env.BALAGAN_WALLET.fetch(new Request('https://wallet.internal' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  }));
}

function snapshot(run: Run | null, balance?: number) {
  return { run: run && { id: run.id, dive: run.dive, finished: run.finished, paid: run.paid, earned: run.earned ?? run.paid * 10 }, balance };
}

export class DiveRoom extends DurableObject<Bindings> {
  async fetch(request: Request): Promise<Response> {
    // Only the outward Worker holds this binding and resolves the account from
    // the Balagan session. Serial processing prevents overlapping batches.
    return this.ctx.blockConcurrencyWhile(async () => {
      const { pathname } = new URL(request.url);
      const userId = request.headers.get('X-Game-User');
      if (!userId) return json({ error: 'Sign in to Balagan.' }, 401);
      const storage = this.ctx.storage;
      let run = await storage.get<Run>('run') ?? null;
      if (pathname === '/run') {
        if (run) {
          run.clock = Date.now();
          const balance = await this.pay(run, userId);
          await storage.put('run', run);
          return json(snapshot(run, balance));
        }
        return json(snapshot(null));
      }

      const raw = await request.text();
      if (raw.length > 1800) return json({ error: 'Input too large.' }, 413);
      let input: { id?: string; mode?: string; from?: number; frames?: number[] };
      try {
        input = JSON.parse(raw);
      } catch {
        return json({ error: 'Invalid input.' }, 400);
      }
      if (!input || typeof input.id !== 'string' || !uuid.test(input.id)) return json({ error: 'Invalid expedition.' }, 400);
      if (pathname === '/enter') {
        if (run && (run.id === input.id || !run.finished)) {
          return json(snapshot(run, await this.pay(run, userId)));
        }
        if (await storage.get('launched:' + input.id)) return json({ error: 'This expedition has ended.' }, 409);
        const paid = await wallet(this.env, '/entry', { game, userId, runId: input.id });
        if (paid.status === 402) return json({ error: 'You need 5 tokens to launch.' }, 402);
        if (!paid.ok) return json({ error: 'The wallet is unavailable. Please retry.' }, 503);
        const { balance } = await paid.json<{ balance: number }>();
        const dayKey = Math.floor(Date.now() / 86_400_000);
        const seed = input.mode === 'daily'
          ? Math.floor(hash(0x9e3779b1, dayKey) * 0x100000000)
          : crypto.getRandomValues(new Uint32Array(1))[0];
        run = { id: input.id, dive: newDive(seed), clock: Date.now(), paid: 0, earned: 0, finished: false };
        await storage.put({ run, ['launched:' + input.id]: true });
        return json(snapshot(run, balance));
      }
      if (!run || run.id !== input.id) return json({ error: 'This expedition has ended.' }, 409);
      const ending = pathname === '/end';
      if (!ending && pathname !== '/step') return json({ error: 'Not found.' }, 404);
      const from = input.from ?? (ending ? run.dive.step : undefined);
      const frames = input.frames ?? (ending ? [] : undefined);
      if (typeof from !== 'number' || !Number.isSafeInteger(from) || from < 0 || !Array.isArray(frames)
        || (!ending && !frames.length) || frames.length > diveBatchSize(run.dive.model) * (ending ? 4 : 2)
        || frames.some(value => !Number.isInteger(value) || value < 0 || value > 24 || (value & 15) > 8)) {
        return json({ error: 'Invalid controls.' }, 400);
      }
      if (run.finished || from > run.dive.step || (!ending && from !== run.dive.step)) {
        return json(snapshot(run, await this.pay(run, userId)));
      }
      // A step request already in flight when the player clicks End may have
      // applied a prefix. Only replay the remaining, unacknowledged inputs.
      const pending = frames.slice(run.dive.step - from);
      if (pending.length) {
        const now = Date.now();
        const dueAt = run.clock + pending.length * diveFrameMs(run.dive.model);
        if (dueAt > now + 300) return json({ wait: Math.max(120, dueAt - now) }, 429);
        run.clock = Math.max(now - 350, dueAt);
        for (const value of pending) advance(run.dive, value);
      }
      run.finished = ending || run.dive.hull <= 0;
      await storage.put('run', run);
      return json(snapshot(run, await this.pay(run, userId)));
    });
  }

  private async pay(run: Run, userId: string) {
    const reached = Math.floor(run.dive.active / rewardSteps);
    let balance: number | undefined;
    while (run.paid < reached) {
      try {
        const response = await wallet(this.env, '/reward', { game, userId, runId: run.id, milestone: run.paid + 1 });
        if (!response.ok) break;
        const reward = await response.json<{ balance: number; amount: number }>();
        balance = reward.balance;
        run.earned = (run.earned ?? run.paid * 10) + (reward.amount ?? 5);
        run.paid++;
        await this.ctx.storage.put('run', run);
      } catch {
        break;
      }
    }
    return balance;
  }
}

const app = new Hono<{ Bindings: Bindings }>();
app.get('/api/health', () => json({ ok: true, game, version: 1 }));

app.get('/auth/start', async c => {
  const verifier = random(32);
  const state = random(16);
  const challenge = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier))));
  const query = new URLSearchParams({ game, state, challenge });
  const target = c.req.query('action') === 'register' ? '/register' : '/api/authorize';
  return redirect(hub + target + '?' + query, pendingCookie + '=' + verifier + '.' + state + cookieAttrs + '900');
});

app.get('/auth/callback', async c => {
  const [verifier, state] = (cookie(c.req.raw, pendingCookie) ?? '').split('.');
  const code = c.req.query('code');
  if (!verifier || !state || !code || c.req.query('state') !== state) {
    return new Response('Sign-in expired. Return to Echo Deep and try again.', { status: 400 });
  }
  const result = await hubRequest(c.env, '/api/exchange', { method: 'POST', headers: {
    'X-Balagan-Game': game, 'X-Balagan-Code': code, 'X-Balagan-Proof': verifier,
  } });
  if (!result.ok) return new Response('Sign-in expired. Return to Echo Deep and try again.', { status: 401 });
  const { token, expiresAt } = await result.json<{ token: string; expiresAt: number }>();
  const age = Math.max(0, Math.min(77 * 86400, expiresAt - Math.floor(Date.now() / 1000)));
  return redirect('/', pendingCookie + '=' + cookieAttrs + '0', sessionCookie + '=' + token + cookieAttrs + age);
});

app.get('/api/profile', async c => {
  const user = await userFor(c.env, c.req.raw);
  if (!user) return json({ user: null });
  const result = await wallet(c.env, '/balance', { userId: user.id });
  if (!result.ok) return json({ user, balance: null });
  const { balance } = await result.json<{ balance: number }>();
  return json({ user, balance });
});

app.on(['GET', 'POST'], ['/api/run', '/api/enter', '/api/step', '/api/end'], async c => {
  const request = c.req.raw;
  const path = new URL(request.url);
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== path.origin) return json({ error: 'Reload this page and try again.' }, 403);
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') ?? '')) return json({ error: 'Invalid controls.' }, 415);
  }
  if ((path.pathname === '/api/run') !== (request.method === 'GET')) return json({ error: 'Method not allowed.' }, 405);
  const user = await userFor(c.env, request);
  if (!user) return json({ error: 'Sign in to Balagan.' }, 401);
  const room = c.env.RUNS.get(c.env.RUNS.idFromName(user.id));
  return room.fetch(new Request('https://echo.internal' + path.pathname.slice(4), {
    method: request.method, headers: { 'X-Game-User': user.id },
    body: request.method === 'POST' ? request.body : undefined,
  }));
});

app.onError(() => json({ error: 'Connection lost. Please try again.' }, 503));
export default app;
