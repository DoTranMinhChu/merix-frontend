/** `getViteConfig` lấy đúng cấu hình của Astro: bí danh đường dẫn, và plugin biên dịch `.astro` mà test render cần. */
import { getViteConfig } from 'astro/config';

// Giờ hiển thị theo máy người đọc; test so với giờ Việt Nam, còn máy CI chạy UTC.
process.env.TZ = 'Asia/Ho_Chi_Minh';

// Test component Solid cần bản trình duyệt của solid-js (không phải bản máy chủ).
export default getViteConfig({
    resolve: { conditions: ['browser', 'development'] },
    test: {
        server: { deps: { inline: [/solid-js/, /@solidjs/] } },
        include: [
            'src/**/*.test.ts',
            'src/**/*.test.tsx',
            'packages/*/test/**/*.test.ts',
            'services/*/test/**/*.test.ts',
        ],
        setupFiles: ['src/test-setup.ts'],
    },
});
