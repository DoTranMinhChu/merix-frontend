import type { APIRoute } from 'astro';

/**
 * Middleware viết lại mọi địa chỉ `/en/…` thành trang thật. Route này chỉ để địa chỉ đó khớp một route:
 * không khớp thì Astro dựng nó qua nhánh lỗi 404 và bỏ mọi `Set-Cookie`.
 */
export const ALL: APIRoute = () => new Response(null, { status: 404 });
