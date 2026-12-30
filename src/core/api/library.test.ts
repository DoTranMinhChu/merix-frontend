import { afterEach, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { getIndicator, listIndicators } from './library';

afterEach(() => vi.unstubAllGlobals());

it.each([
    '<html>',
    'null',
    '"x"',
    '[]',
    '{}',
    '{"selected":{}}',
    '{"selected":null,"versions":[]}',
    '{"selected":{},"versions":{}}',
    '{"selected":{},"versions":[null]}',
])('a 200 that is not an indicator is an error: %s', async (body) => {
    vi.stubGlobal('fetch', async () => new Response(body));
    expect(await getIndicator('rsi', null, '203.0.113.7')).toMatchObject({
        kind: 'error',
        status: 503,
        code: 'BAD_GATEWAY',
    });
});

it.each([
    '<html>',
    'null',
    '"x"',
    '[]',
    '{}',
    '{"items":null}',
    '{"items":{}}',
    '{"items":[null]}',
])('a 200 that is not a list of indicators is an error: %s', async (body) => {
    vi.stubGlobal('fetch', async () => new Response(body));
    expect(await listIndicators(new URLSearchParams(), '203.0.113.7')).toMatchObject({
        kind: 'error',
        status: 503,
        code: 'BAD_GATEWAY',
    });
});

it('a card without likes or signals reads as having none', async () => {
    const items = [{ slug: 'a' }, { slug: 'b', likeCount: 4, signals: ['BUY'] }];
    vi.stubGlobal('fetch', async () => Response.json({ items, nextCursor: null }));
    expect(await listIndicators(new URLSearchParams(), '203.0.113.7')).toEqual({
        kind: 'ok',
        data: {
            items: [
                { slug: 'a', likeCount: 0, signals: [] },
                { slug: 'b', likeCount: 4, signals: ['BUY'] },
            ],
            nextCursor: null,
        },
    });
});

it('a version without signals reads as having none', async () => {
    const versions = [{ versionId: 2, signals: ['FILTER'] }, { versionId: 1 }];
    vi.stubGlobal('fetch', async () => Response.json({ selected: { versionId: 1 }, versions }));
    expect(await getIndicator('rsi', null, '203.0.113.7')).toEqual({
        kind: 'ok',
        data: {
            selected: { versionId: 1, signals: [] },
            versions: [versions[0], { versionId: 1, signals: [] }],
        },
    });
});
