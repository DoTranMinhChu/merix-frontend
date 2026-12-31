import type { APIRoute } from 'astro';

/** Không gọi backend: chỉ cho biết tiến trình này còn sống. */
export const GET: APIRoute = () =>
    new Response(JSON.stringify({ status: 'ok', service: 'frontend' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
