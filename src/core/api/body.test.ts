import { describe, expect, it } from 'vitest';
import { readTextLimited } from './body';

/** Request khai thân là luồng, đếm số mẩu đã bị kéo và việc luồng có bị huỷ không. */
function streamed(chunks: Uint8Array[], headers: Record<string, string> = {}) {
    const seen = { pulled: 0, cancelled: false };
    const body = new ReadableStream<Uint8Array>(
        {
            pull(controller) {
                const chunk = chunks[seen.pulled];
                if (!chunk) return controller.close();
                seen.pulled += 1;
                controller.enqueue(chunk);
            },
            cancel() {
                seen.cancelled = true;
            },
        },
        { highWaterMark: 0 },
    );
    const request = new Request('http://localhost/', {
        method: 'PUT',
        headers,
        body,
        duplex: 'half',
    } as RequestInit);
    return { request, seen };
}

describe('readTextLimited', () => {
    it('joins a character split across chunks, up to exactly the limit', async () => {
        const bytes = new TextEncoder().encode('ađ');
        const { request } = streamed([bytes.slice(0, 2), bytes.slice(2)]);
        expect(await readTextLimited(request, 3)).toBe('ađ');
    });

    it('stops pulling and cancels once the limit is passed', async () => {
        const { request, seen } = streamed(Array.from({ length: 1000 }, () => new Uint8Array(100)));
        expect(await readTextLimited(request, 250)).toBeNull();
        expect(seen).toEqual({ pulled: 3, cancelled: true });
    });

    it('refuses a declared length over the limit without reading', async () => {
        const { request, seen } = streamed([new Uint8Array(1)], { 'content-length': '251' });
        expect(await readTextLimited(request, 250)).toBeNull();
        expect(seen.pulled).toBe(0);
    });

    it('a request without a body is empty', async () => {
        expect(await readTextLimited(new Request('http://localhost/'), 10)).toBe('');
    });
});
