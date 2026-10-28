// @ts-check
import { defineConfig, envField } from 'astro/config';
import solid from '@astrojs/solid-js';
import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
    srcDir: 'src',
    // SSR cho user page: trang công khai, cần SEO và phải xem được nhanh.
    // Khu vực admin là SPA island, Solid router lo điều hướng sau lần tải đầu.
    output: 'server',
    adapter: node({ mode: 'standalone' }),
    integrations: [solid()],

    // ADR-035. `prefixDefaultLocale: false` là điểm quan trọng: đường dẫn tiếng Việt hiện tại
    // (`/`, `/asset/FPT`) KHÔNG đổi, nên không gãy liên kết cũ, không gãy SEO, không cần
    // redirect. Tiếng Anh nằm dưới `/en/…`.
    //
    // `routing.fallbackType: 'rewrite'` để một trang chưa có bản `/en/` vẫn phục vụ được nội
    // dung mặc định thay vì 404 — chữ trong trang vẫn dịch, vì chữ đến từ catalog chứ không từ
    // file trang.
    i18n: {
        defaultLocale: 'vi',
        locales: ['vi', 'en'],
        routing: {
            prefixDefaultLocale: false,
            fallbackType: 'rewrite',
        },
        fallback: { en: 'vi' },
    },

    vite: {
        plugins: [tailwindcss()],
        resolve: {
            // `vitest.config.ts` dựng cấu hình của nó từ chính file này qua `getViteConfig`,
            // nên bí danh chỉ khai một lần và test resolve giống hệt ứng dụng.
            alias: {
                '@': '/src',
                '@core': '/src/core',
                '@layouts': '/src/layouts',
                '@modules': '/src/modules',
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
