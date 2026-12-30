// @ts-check
import { defineConfig, envField } from 'astro/config';
import solid from '@astrojs/solid-js';
import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';

// Astro không nạp `.env` vào `process.env` cho file cấu hình, nên phải nạp ở đây.
const { PUBLIC_SITE_URL } = {
    ...loadEnv(process.env.NODE_ENV || 'production', process.cwd(), 'PUBLIC_'),
    ...process.env,
};
if (!PUBLIC_SITE_URL && process.argv.includes('build'))
    console.warn('PUBLIC_SITE_URL trống: bản build này chỉ nhận form từ localhost và 127.0.0.1.');

export default defineConfig({
    srcDir: 'src',
    // SSR cho user page: trang công khai, cần SEO và phải xem được nhanh.
    // Khu vực admin là SPA island, Solid router lo điều hướng sau lần tải đầu.
    output: 'server',
    adapter: node({ mode: 'standalone' }),
    integrations: [solid()],

    // Không khai tên máy được phép thì bản build coi mọi request là `http://localhost` không cổng,
    // và mọi form POST từ trình duyệt bị 403 vì `Origin` không khớp. Tên miền thật đến từ
    // `PUBLIC_SITE_URL` lúc build.
    security: {
        allowedDomains: [
            { hostname: 'localhost' },
            { hostname: '127.0.0.1' },
            ...(PUBLIC_SITE_URL ? [{ hostname: new URL(PUBLIC_SITE_URL).hostname }] : []),
        ],
    },

    // ADR-035. `prefixDefaultLocale: false` là điểm quan trọng: đường dẫn tiếng Việt hiện tại
    // (`/`, `/asset/FPT`) KHÔNG đổi, nên không gãy liên kết cũ, không gãy SEO, không cần
    // redirect. Tiếng Anh nằm dưới `/en/…`.
    //
    // Không dùng `i18n.fallback`: nó làm `/en/` render hai lần (một lần 404, một lần rewrite).
    // `src/middleware.ts` rewrite `/en/…` sang trang mặc định một lần; chữ vẫn dịch vì đến từ
    // catalog chứ không từ file trang.
    i18n: {
        defaultLocale: 'vi',
        locales: ['vi', 'en'],
        routing: {
            prefixDefaultLocale: false,
        },
    },

    vite: {
        plugins: [tailwindcss()],
        build: {
            // Astro nhúng script dưới 4 kB thẳng vào HTML, và CSP (`script-src 'self'`) chặn nó mà
            // không báo gì trên trang. `undefined`: tài nguyên khác giữ cách mặc định.
            assetsInlineLimit: (file) => (file.endsWith('.js') ? false : undefined),
        },
        resolve: {
            // `vitest.config.ts` dựng cấu hình của nó từ chính file này qua `getViteConfig`,
            // nên bí danh chỉ khai một lần và test resolve giống hệt ứng dụng.
            alias: {
                '@': '/src',
                '@core': '/src/core',
                '@layouts': '/src/layouts',
                '@modules': '/src/modules',
                // Package dùng mã nguồn trực tiếp, Vite tự biên dịch; chưa có bản `dist`.
                '@merix/analysis': '/packages/analysis/src/index.ts',
                '@merix/chart': '/packages/chart/src/index.ts',
                '@merix/formula': '/packages/formula/src/index.ts',
                '@merix/market': '/packages/market/src/index.ts',
            },
        },
    },

    env: {
        schema: {
            // SSR gọi thẳng main-service; trình duyệt không bao giờ thấy biến này.
            BACKEND_URL: envField.string({
                context: 'server',
                access: 'secret',
                default: 'http://127.0.0.1:8080',
            }),
            PUBLIC_APP_NAME: envField.string({
                context: 'client',
                access: 'public',
                default: 'MERIX',
            }),
        },
    },
});
