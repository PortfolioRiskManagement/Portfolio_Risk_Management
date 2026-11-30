// Purpose: Verify how the mobile app talks to the FIN/AI server: addresses, timeouts, quotes, history and SnapTrade data.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Api = typeof import('./api');
type Quotes = typeof import('./quotes');
type Snap = typeof import('./snaptrade');

let api: Api;
let quotes: Quotes;
let snap: Snap;
// The same (fresh) copy of the react-native stand-in that api.ts sees.
let Platform: typeof import('react-native').Platform;

function serve(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  const fn = vi.fn().mockResolvedValue({ ok: init.ok ?? true, status: init.status ?? 200, json: async () => body });
  vi.stubGlobal('fetch', fn);
  return fn;
}

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.resetModules();
  Platform = (await import('react-native')).Platform;
  Platform.OS = 'ios';
  api = await import('./api');
  quotes = await import('./quotes');
  snap = await import('./snaptrade');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('apiBaseUrl', () => {
  it('uses localhost on iPhone and the web', () => {
    expect(api.apiBaseUrl()).toBe('http://127.0.0.1:5001');
  });

  it("uses the Android emulator's address for the host computer", () => {
    Platform.OS = 'android';
    expect(api.apiBaseUrl()).toBe('http://10.0.2.2:5001');
  });

  it('prefers EXPO_PUBLIC_API_URL and trims a trailing slash', () => {
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://api.finai.test/');
    expect(api.apiBaseUrl()).toBe('https://api.finai.test');
  });
});

describe('fetchJson', () => {
  it('returns parsed data on success', async () => {
    const fetchMock = serve({ hello: 'world' });

    expect(await api.fetchJson('/api/health')).toEqual({ kind: 'ok', data: { hello: 'world' } });
    expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:5001/api/health');
  });

  it('reports the status for an error response', async () => {
    serve({ error: 'nope' }, { ok: false, status: 502 });

    expect(await api.fetchJson('/x')).toEqual({ kind: 'http', status: 502 });
  });

  it('reports a network problem when the server is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Network request failed')));

    expect(await api.fetchJson('/x')).toEqual({ kind: 'network' });
  });

  it('treats a non-JSON success as a network problem and a non-JSON error as its status', async () => {
    const notJson = { json: async () => { throw new SyntaxError('Unexpected token <'); } };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: true, status: 200, ...notJson }).mockResolvedValueOnce({ ok: false, status: 500, ...notJson }));

    expect(await api.fetchJson('/x')).toEqual({ kind: 'network' });
    expect(await api.fetchJson('/x')).toEqual({ kind: 'http', status: 500 });
  });

  it('gives up after the timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, { signal }: { signal: AbortSignal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))),
    );

    const pending = api.fetchJson('/slow', 1000);
    await vi.advanceTimersByTimeAsync(1001);

    expect(await pending).toEqual({ kind: 'network' });
  });
});

describe('fetchQuote', () => {
  it('returns price and daily change', async () => {
    const fetchMock = serve({ success: true, price: 190, changePercent: -1.2 });

    expect(await quotes.fetchQuote('aapl')).toEqual({ price: 190, changePercent: -1.2 });
    expect(fetchMock.mock.calls[0][0]).toContain('/api/quote?symbol=AAPL');
  });

  it.each([
    [{ success: true, price: 0 }],
    [{ success: true, price: -5 }],
    [{ success: true, price: 'n/a' }],
    [{ success: false }],
  ])('rejects an unusable price: %j', async (body) => {
    serve(body);
    expect(await quotes.fetchQuote('X')).toBeNull();
  });

  it('drops a daily change that is not a real number', async () => {
    serve({ success: true, price: 10, changePercent: null });
    expect((await quotes.fetchQuote('X'))?.changePercent).toBeNull();
  });
});

describe('fetchHistory', () => {
  it('keeps only valid, positive data points', async () => {
    serve({ success: true, times: [1, 2, 3, 'x', 5], prices: [10, null, -1, 4, 12] });

    expect(await quotes.fetchHistory('aapl', 30)).toEqual({ times: [1, 5], prices: [10, 12] });
  });

  it('returns null when there is no usable history', async () => {
    serve({ success: true, times: [], prices: [] });
    expect(await quotes.fetchHistory('X', 30)).toBeNull();
  });

  it('caches results but retries soon after a network failure', async () => {
    const ok = { ok: true, status: 200, json: async () => ({ success: true, times: [1], prices: [5] }) };
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(ok);
    vi.stubGlobal('fetch', fetchMock);

    expect(await quotes.fetchHistory('AAPL', 30)).toBeNull();
    expect(await quotes.fetchHistory('AAPL', 30)).toEqual({ times: [1], prices: [5] });
    expect(await quotes.fetchHistory('aapl', 30)).toEqual({ times: [1], prices: [5] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('fetchSnapTradePortfolio', () => {
  it('returns cleaned-up brokerage data', async () => {
    serve({ success: true, accountValueCad: 'x', accountCount: 2, accounts: null, holdings: [{ symbol: 'XEQT' }] });

    const result = await snap.fetchSnapTradePortfolio();

    expect(result).toEqual({
      ok: true,
      data: { success: true, source: 'live', accountValueCad: 0, accountCount: 2, accounts: [], holdings: [{ symbol: 'XEQT' }] },
    });
  });

  it('says "offline" when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));

    expect(await snap.fetchSnapTradePortfolio()).toEqual({ ok: false, reason: 'offline' });
  });

  it('says "unavailable" when SnapTrade is not set up', async () => {
    serve({ success: false, code: 'snaptrade_unavailable' }, { ok: false, status: 502 });

    expect(await snap.fetchSnapTradePortfolio()).toEqual({ ok: false, reason: 'unavailable' });
  });
});

describe('fetchSnapTradeHistory', () => {
  it('drops bad points, sorts by time, and caches', async () => {
    const fetchMock = serve({ success: true, points: [{ time: 3, value: 30 }, { time: 1, value: 10 }, { time: 'x', value: 1 }, null] });

    expect(await snap.fetchSnapTradeHistory(90)).toEqual([{ time: 1, value: 10 }, { time: 3, value: 30 }]);
    await snap.fetchSnapTradeHistory(90);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns nothing, and does not cache, when the history is unavailable', async () => {
    const fetchMock = serve({ success: false }, { ok: false, status: 502 });

    expect(await snap.fetchSnapTradeHistory(30)).toEqual([]);
    await snap.fetchSnapTradeHistory(30);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
