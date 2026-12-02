// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AxiosError, AxiosRequestConfig, AxiosResponse } from 'axios';

/*
  The refresh interceptor is the one piece of the HTTP layer a user feels:
  get it wrong and every expired access token is a trip back to the login
  screen. These tests pin the contract in `http.ts`:

  - a 401 refreshes once and retries the original request
  - a second 401, or a failed refresh, signs the user out
  - concurrent 401s share one refresh call
  - the login endpoint never triggers a refresh

  No mocking library: axios lets an adapter stand in for the network, and
  every client created after `axios.defaults.adapter` is set inherits it —
  including the private refresh client inside `http.ts`.
*/

type Route = (config: AxiosRequestConfig) => [number, unknown];

function fakeNetwork(routes: Record<string, Route>) {
  const calls: string[] = [];
  const adapter = async (config: AxiosRequestConfig): Promise<AxiosResponse> => {
    const key = `${(config.method ?? 'get').toUpperCase()} ${config.url ?? ''}`;
    calls.push(key);
    const route = routes[key];
    if (!route) throw new Error(`No route for ${key}`);
    const [status, data] = route(config);
    const response: AxiosResponse = { status, statusText: String(status), data, headers: {}, config: config as AxiosResponse['config'] };
    if (status >= 400) {
      const error = new Error(`Request failed with status code ${status}`) as AxiosError;
      error.isAxiosError = true;
      error.response = response;
      error.config = config as AxiosError['config'];
      error.toJSON = () => ({});
      throw error;
    }
    return response;
  };
  return { adapter, calls };
}

async function boot(routes: Record<string, Route>) {
  vi.resetModules();
  const axios = (await import('axios')).default;
  const network = fakeNetwork(routes);
  axios.defaults.adapter = network.adapter;
  const mod = await import('./http');
  return { ...mod, ...network };
}

/*
  Warm the module graph once per file. Every test resets modules and imports
  a fresh copy, and the first import in a worker also pays for transforming
  the whole graph. Under a full parallel run that one-off cost took the first
  test from about 0.5 s to past its 5 s timeout, and the timed-out test's
  retries then landed in the next test's fake network. Done here, the cost
  falls on the hook (10 s budget) and every test still gets a fresh module.
*/
beforeAll(async () => {
  await import('./http');
});

const authHeader = (config: AxiosRequestConfig) => String((config.headers as Record<string, unknown> | undefined)?.Authorization ?? '');

describe('401 → refresh → retry', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('refreshes once and replays the request with the new token', async () => {
    const { http, tokenStorage, setUnauthorizedHandler, calls } = await boot({
      'GET /tasks': (config) => (authHeader(config) === 'Bearer fresh' ? [200, { data: ['ok'] }] : [401, { message: 'expired' }]),
      'POST /auth/refresh': () => [200, { accessToken: 'fresh' }],
    });
    tokenStorage.set('expired');
    const signedOut = vi.fn();
    setUnauthorizedHandler(signedOut);

    const response = await http.get('/tasks');

    expect(response.status).toBe(200);
    expect(calls).toEqual(['GET /tasks', 'POST /auth/refresh', 'GET /tasks']);
    expect(tokenStorage.get()).toBe('fresh');
    expect(signedOut).not.toHaveBeenCalled();
  });

  it('signs out when the retried request is refused again', async () => {
    const { http, tokenStorage, setUnauthorizedHandler, calls } = await boot({
      'GET /tasks': () => [401, { message: 'expired' }],
      'POST /auth/refresh': () => [200, { accessToken: 'fresh' }],
    });
    tokenStorage.set('expired');
    const signedOut = vi.fn();
    setUnauthorizedHandler(signedOut);

    await expect(http.get('/tasks')).rejects.toMatchObject({ statusCode: 401 });
    // Exactly one refresh, one retry — never a loop.
    expect(calls).toEqual(['GET /tasks', 'POST /auth/refresh', 'GET /tasks']);
    expect(signedOut).toHaveBeenCalledTimes(1);
    expect(tokenStorage.get()).toBeNull();
  });

  it('signs out when the refresh itself fails', async () => {
    const { http, tokenStorage, setUnauthorizedHandler, calls } = await boot({
      'GET /tasks': () => [401, { message: 'expired' }],
      'POST /auth/refresh': () => [401, { message: 'no cookie' }],
    });
    tokenStorage.set('expired');
    const signedOut = vi.fn();
    setUnauthorizedHandler(signedOut);

    await expect(http.get('/tasks')).rejects.toMatchObject({ statusCode: 401 });
    expect(calls).toEqual(['GET /tasks', 'POST /auth/refresh']);
    expect(signedOut).toHaveBeenCalledTimes(1);
  });

  it('shares one refresh between concurrent 401s', async () => {
    const reply: Route = (config) => (authHeader(config) === 'Bearer fresh' ? [200, { data: [] }] : [401, {}]);
    const { http, tokenStorage, calls } = await boot({
      'GET /a': reply,
      'GET /b': reply,
      'GET /c': reply,
      'POST /auth/refresh': () => [200, { accessToken: 'fresh' }],
    });
    tokenStorage.set('expired');

    await Promise.all([http.get('/a'), http.get('/b'), http.get('/c')]);
    expect(calls.filter((call) => call === 'POST /auth/refresh')).toHaveLength(1);
  });

  it('never refreshes on a rejected login', async () => {
    const { http, calls } = await boot({
      'POST /auth/login': () => [401, { message: 'Invalid credentials' }],
      'POST /auth/refresh': () => [200, { accessToken: 'fresh' }],
    });

    await expect(http.post('/auth/login', {})).rejects.toMatchObject({ statusCode: 401, message: 'Invalid credentials' });
    expect(calls).toEqual(['POST /auth/login']);
  });

  it('hands a 403 to the forbidden handler with the path that produced it', async () => {
    const { http, setForbiddenHandler } = await boot({
      'DELETE /companies/1': () => [403, { message: 'Forbidden' }],
    });
    const forbidden = vi.fn();
    setForbiddenHandler(forbidden);

    await expect(http.delete('/companies/1')).rejects.toMatchObject({ statusCode: 403 });
    expect(forbidden).toHaveBeenCalledWith('/companies/1');
  });

  it('never refreshes the session on a 403 — that is an authorization answer, not an expired token', async () => {
    const { http, calls } = await boot({
      'DELETE /companies/1': () => [403, { message: 'Forbidden' }],
    });

    await expect(http.delete('/companies/1')).rejects.toMatchObject({ statusCode: 403 });

    expect(calls).toEqual(['DELETE /companies/1']);
  });

  it('refreshes once on a 401 and retries the original request exactly once', async () => {
    let attempts = 0;
    const { http, calls } = await boot({
      'GET /tasks': () => (++attempts === 1 ? [401, { message: 'expired' }] : [200, []]),
      'POST /auth/refresh': () => [200, { accessToken: 'fresh', user: { id: 'u1', email: 'a@b.com' } }],
    });

    await expect(http.get('/tasks')).resolves.toMatchObject({ status: 200 });
    expect(calls).toEqual(['GET /tasks', 'POST /auth/refresh', 'GET /tasks']);
  });
});

/*
  F-8: two tabs refreshing at the same moment. The API rotates a single
  refresh token per user, so the second of two simultaneous refreshes signs
  the user out everywhere. The refresh queues on a Web Lock shared by every
  tab; these tests stand in a minimal lock manager for jsdom, which has none.
*/
describe('refresh across tabs (F-8)', () => {
  function fakeLocks() {
    const held: string[] = [];
    let queue: Promise<unknown> = Promise.resolve();
    const request = vi.fn((name: string, _options: unknown, callback: () => Promise<unknown>) => {
      const run = queue.then(async () => {
        held.push(name);
        try {
          return await callback();
        } finally {
          held.splice(held.indexOf(name), 1);
        }
      });
      queue = run.catch(() => undefined);
      return run;
    });
    return { request, held };
  }

  function installLocks(locks: unknown) {
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  }

  it('refreshes inside the shared lock', async () => {
    const locks = fakeLocks();
    installLocks(locks);
    let heldDuringRefresh: string[] = [];
    const { refreshSession, REFRESH_LOCK_NAME } = await boot({
      'POST /auth/refresh': () => {
        heldDuringRefresh = [...locks.held];
        return [200, { accessToken: 'fresh' }];
      },
    });

    await expect(refreshSession()).resolves.toBe('fresh');
    expect(locks.request).toHaveBeenCalledTimes(1);
    expect(locks.request.mock.calls[0][0]).toBe(REFRESH_LOCK_NAME);
    expect(heldDuringRefresh).toEqual([REFRESH_LOCK_NAME]);
    installLocks(undefined);
  });

  it('still refreshes when the lock manager refuses', async () => {
    installLocks({ request: vi.fn(() => Promise.reject(new DOMException('denied', 'SecurityError'))) });
    const { refreshSession, calls } = await boot({
      'POST /auth/refresh': () => [200, { accessToken: 'fresh' }],
    });

    await expect(refreshSession()).resolves.toBe('fresh');
    expect(calls).toEqual(['POST /auth/refresh']);
    installLocks(undefined);
  });

  it('refreshes without a lock where the browser has none', async () => {
    installLocks(undefined);
    const { refreshSession, calls } = await boot({
      'POST /auth/refresh': () => [200, { accessToken: 'fresh' }],
    });

    await expect(refreshSession()).resolves.toBe('fresh');
    expect(calls).toEqual(['POST /auth/refresh']);
  });
});

describe('two tabs, one rotating refresh cookie (F-8)', () => {
  /*
    A server that keeps one refresh token per user and rotates it, as the API
    does: a refresh carrying any other token is refused. The cookie jar is
    shared by both "tabs", like a browser's. Each tab is its own copy of
    http.ts with its own `refreshInFlight`, so only the cross-tab lock can
    keep the two refreshes apart.
  */
  async function twoTabs(withLock: boolean) {
    let serverToken = 'cookie-1';
    let jar = 'cookie-1';
    let issued = 0;
    const refused: string[] = [];
    const tab = async () => {
      vi.resetModules();
      const axios = (await import('axios')).default;
      axios.defaults.adapter = async (config: AxiosRequestConfig): Promise<AxiosResponse> => {
        const sent = jar; // the browser attaches the cookie it holds now
        await new Promise((resolve) => setTimeout(resolve, 5));
        const ok = sent === serverToken;
        if (ok) {
          issued += 1;
          serverToken = `cookie-${issued + 1}`;
          jar = serverToken;
        } else {
          refused.push(sent);
        }
        const status = ok ? 200 : 401;
        const response: AxiosResponse = { status, statusText: String(status), data: ok ? { accessToken: `token-${issued}` } : {}, headers: {}, config: config as AxiosResponse['config'] };
        if (!ok) {
          const error = new Error('refused') as AxiosError;
          error.isAxiosError = true;
          error.response = response;
          error.config = config as AxiosError['config'];
          error.toJSON = () => ({});
          throw error;
        }
        return response;
      };
      return import('./http');
    };

    let queue: Promise<unknown> = Promise.resolve();
    const locks = {
      request: (_name: string, _options: unknown, callback: () => Promise<unknown>) => {
        const run = queue.then(callback);
        queue = run.catch(() => undefined);
        return run;
      },
    };
    Object.defineProperty(navigator, 'locks', { value: withLock ? locks : undefined, configurable: true });

    const first = await tab();
    const second = await tab();
    const results = await Promise.all([first.refreshSession(), second.refreshSession()]);
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
    return { results, refused };
  }

  it('without a shared lock the second tab is refused (the defect)', async () => {
    const { results, refused } = await twoTabs(false);
    expect(results.filter((token) => token === null)).toHaveLength(1);
    expect(refused).toEqual(['cookie-1']);
  });

  it('with the lock both tabs stay signed in', async () => {
    const { results, refused } = await twoTabs(true);
    expect(results).toEqual(['token-1', 'token-2']);
    expect(refused).toEqual([]);
  });
});
