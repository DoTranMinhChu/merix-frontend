import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import * as api from './community';

let calls: { sent: string; body: unknown; auth: string | undefined; ip: string | undefined }[];
const caller = { token: 'jwt', clientIp: '203.0.113.7' };
const guest = { clientIp: '203.0.113.7' };

beforeEach(() => {
    calls = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            const headers = init.headers as Record<string, string>;
            calls.push({
                sent: `${init.method} ${url.replace('http://backend.test/api/v1/', '')}`,
                body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
                auth: headers.Authorization,
                ip: headers['X-Forwarded-For'],
            });
            return Response.json({});
        }),
    );
});
afterEach(() => vi.unstubAllGlobals());

describe('community on the server', () => {
    it('a visitor reads authors and comments without a token, a reader with one', async () => {
        await api.getAuthor(guest, 'lan');
        await api.getSocial(guest, 12);
        await api.getSocial(caller, '12', { thread: '9' });
        expect(calls.map((c) => [c.sent, c.auth])).toEqual([
            ['GET authors/lan', undefined],
            ['GET indicator-social/12', undefined],
            ['GET indicator-social/12?thread=9', 'Bearer jwt'],
        ]);
        expect(calls.every((c) => c.ip === '203.0.113.7')).toBe(true);
    });

    it('what comes from an address or a form cannot change the path', async () => {
        await api.getAuthor(guest, 'a/../../admin/users?x=1');
        await api.getSocial(guest, 12, { before: '5&thread=1#', thread: null });
        await api.putBlockedDomain(caller, 'HTTPS://Bit.ly/x');
        await api.deleteBlockedDomain(caller, 'bit.ly');
        await api.getQueue(caller, { state: 'open', before: '7&state=closed' });
        expect(calls.map((c) => c.sent)).toEqual([
            'GET authors/a%2F..%2F..%2Fadmin%2Fusers%3Fx%3D1',
            'GET indicator-social/12?before=5%26thread%3D1%23',
            'PUT moderation/blocked-domains/HTTPS%3A%2F%2FBit.ly%2Fx',
            'DELETE moderation/blocked-domains/bit.ly',
            'GET moderation/queue?state=open&before=7%26state%3Dclosed',
        ]);
    });

    it('a decision carries what the moderator saw', async () => {
        const input = {
            caseId: '4',
            action: 'HIDE',
            rule: 'SCAM',
            note: '',
            lastDecisionId: null,
        } as const;
        await api.decide(caller, input);
        await api.getNotifications(caller);
        await api.getBlockedDomains(caller);
        expect(calls[0]).toMatchObject({ sent: 'POST moderation/decisions', body: input });
        expect(calls.slice(1).map((c) => c.sent)).toEqual([
            'GET me/notifications',
            'GET moderation/blocked-domains',
        ]);
    });
});
