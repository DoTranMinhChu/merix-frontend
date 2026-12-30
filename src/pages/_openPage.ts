/** Dùng trong test: dựng cả một trang với backend giả. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { vi } from 'vitest';

/** Trả lời theo đường gọi; đường không khai thì 404 `NOT_FOUND`, `null` là không kết nối được. */
export function backend(routes: Record<string, [number, unknown] | null>) {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL | Request) => {
            const path = new URL(input instanceof Request ? input.url : input).pathname;
            const answer = routes[path];
            if (answer === null) throw new TypeError('fetch failed');
            const [status, body] = answer ?? [404, { code: 'NOT_FOUND', message: 'none' }];
            return new Response(JSON.stringify(body), {
                status,
                headers: { 'Content-Type': 'application/json' },
            });
        }),
    );
}

export async function openPage(
    Page: Parameters<AstroContainer['renderToResponse']>[0],
    path: string,
    params: Record<string, string> = {},
    locale: 'vi' | 'en' = 'vi',
) {
    const container = await AstroContainer.create();
    // Trang đọc `Astro.clientAddress`; container không có adapter nên gắn IP như adapter làm.
    const request = Object.assign(new Request(`http://localhost${path}`), {
        [Symbol.for('astro.clientAddress')]: '127.0.0.1',
    });
    const res = await container.renderToResponse(Page, {
        params,
        request,
        locals: { theme: 'dark', locale, user: null, profile: null },
    });
    return {
        status: res.status,
        location: res.headers.get('Location'),
        html: await res.text(),
    };
}
