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
        await api.getSocial(guest, 12, { slug: 'rsi' });
        await api.getSocial(caller, '12', { slug: 'rsi', thread: '9' });
        expect(calls.map((c) => [c.sent, c.auth])).toEqual([
            ['GET authors/lan', undefined],
            ['GET indicator-social/12?slug=rsi', undefined],
            ['GET indicator-social/12?slug=rsi&thread=9', 'Bearer jwt'],
        ]);
        expect(calls.every((c) => c.ip === '203.0.113.7')).toBe(true);
    });

    it('what comes from an address or a form cannot change the path', async () => {
        await api.getSocial(guest, 12, { slug: 'rsi', before: '5&thread=1#', thread: null });
        await api.putBlockedDomain(caller, 'HTTPS://Bit.ly/x');
        await api.deleteBlockedDomain(caller, 'bit.ly');
        await api.getQueue(caller, { state: 'open', before: '7&state=closed' });
        expect(calls.map((c) => c.sent)).toEqual([
            'GET indicator-social/12?slug=rsi&before=5%26thread%3D1%23',
            'PUT moderation/blocked-domains/bit.ly',
            'DELETE moderation/blocked-domains/bit.ly',
            'GET moderation/queue?state=open&before=7%26state%3Dclosed',
        ]);
    });

    it.each(['', '.', '..', 'a/../../admin/users?x=1', 'lan%2f..', 'tên', ' lan', 'lan\n'])(
        'a handle that cannot exist is not found, without asking: "%s"',
        async (handle) => {
            expect(await api.getAuthor(guest, handle)).toMatchObject({
                kind: 'error',
                status: 404,
                code: 'AUTHOR_NOT_FOUND',
            });
            expect(calls).toEqual([]);
        },
    );

    it.each([
        '',
        ' ',
        '.',
        '..',
        'bit',
        'a..b',
        'https://',
        'https:///..',
        '../queue',
        'a b.vn',
        // Backend chỉ nhận chữ Latinh không dấu.
        'tên-miền.vn',
        'x.vn@..',
        `${'a'.repeat(250)}.com`,
    ])('what is not a domain is refused without asking: "%s"', async (domain) => {
        for (const send of [api.putBlockedDomain, api.deleteBlockedDomain])
            expect(await send(caller, domain)).toMatchObject({
                kind: 'error',
                status: 400,
                code: 'DOMAIN_INVALID',
            });
        expect(calls).toEqual([]);
    });

    it.each([
        [' T.me ', 't.me'],
        ['http://chat.whatsapp.com/abc?x=1', 'chat.whatsapp.com'],
        ['ｔ.ｍｅ', 't.me'],
        ['xn--tn-mia.vn#a', 'xn--tn-mia.vn'],
        // Các dòng của `a_pasted_address_becomes_a_bare_domain` ở backend.
        ['HTTPS://Bit.ly/x', 'bit.ly'],
        [' https://www.Example.com:8080/a?b=c#d ', 'example.com'],
        ['user:pass@t.me/x', 't.me'],
        ['@x.vn', 'x.vn'],
        ['zalo.me.', 'zalo.me'],
        ['ｔ。ｍｅ', 't.me'],
        ['www.com', 'www.com'],
        ['a.vn/?to=https://b.vn', 'a.vn'],
    ])('a pasted address gives its domain: %s', async (typed, domain) => {
        expect(await api.putBlockedDomain(caller, typed)).toEqual({ kind: 'ok', data: domain });
        expect(calls[0]!.sent).toBe(`PUT moderation/blocked-domains/${domain}`);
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
