import { afterEach, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { getIndicator } from './library';

afterEach(() => vi.unstubAllGlobals());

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
