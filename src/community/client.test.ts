// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callCommunity } from './client';

let init: RequestInit | undefined;
const answer = (reply: () => Response | Promise<Response>) =>
    vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, options: RequestInit) => {
            init = options;
            return reply();
        }),
    );

beforeEach(() => {
    document.documentElement.dataset.account = '7';
});
afterEach(() => vi.unstubAllGlobals());

describe('callCommunity', () => {
    it('returns the data, and null for a 204', async () => {
        answer(() => Response.json({ count: 2 }));
        expect(await callCommunity('GET', 'unread')).toEqual({ ok: true, data: { count: 2 } });
        expect(init!.headers).toEqual({ 'X-Merix-Account': '7' });
        answer(() => new Response(null, { status: 204 }));
        expect(await callCommunity('DELETE', 'comments/1')).toEqual({ ok: true, data: null });
    });

    it('a page built signed out sends no account, so the proxy can tell', async () => {
        delete document.documentElement.dataset.account;
        answer(() => Response.json({ code: 'ACCOUNT_MISMATCH' }, { status: 401 }));
        expect(await callCommunity('PUT', 'likes/1')).toEqual({
            ok: false,
            status: 401,
            code: 'ACCOUNT_MISMATCH',
        });
        expect(init!.headers).toEqual({ 'Content-Type': 'application/json' });
    });

    it.each([429, 503])('keeps Retry-After of a %i', async (status) => {
        answer(() => Response.json({ code: 'X' }, { status, headers: { 'Retry-After': '9' } }));
        expect(await callCommunity('PUT', 'likes/1')).toEqual({
            ok: false,
            status,
            code: 'X',
            retryAfter: 9,
        });
    });

    it('never throws', async () => {
        const NETWORK = { ok: false, status: 0, code: 'NETWORK' };
        answer(() => Promise.reject(new TypeError('down')));
        expect(await callCommunity('GET', 'unread')).toEqual(NETWORK);
        answer(() => new Response('<html>'));
        expect(await callCommunity('GET', 'unread')).toEqual(NETWORK);
        answer(() => new Response('<html>', { status: 502 }));
        expect(await callCommunity('GET', 'unread')).toMatchObject({
            status: 502,
            code: 'UNKNOWN',
        });
    });
});
