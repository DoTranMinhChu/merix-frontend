/**
 * Cấu hình Vitest, dựng **từ chính cấu hình Astro**.
 *
 * # Vì sao không tự khai lại
 *
 * `vitest` chạy độc lập, không đọc `astro.config.mjs`. Khai lại bí danh đường dẫn ở đây thì một
 * import `@core/...` trong test **biên dịch được** (`astro check` tra `tsconfig`) nhưng có thể
 * **không chạy được**, và hai bản sao sẽ lệch nhau vào một ngày không ai nhớ.
 *
 * `getViteConfig` trả về đúng cấu hình Vite mà Astro dùng — bí danh, plugin Tailwind, **và
 * plugin biên dịch `.astro`**. Cái cuối là thứ làm `src/modules/render.test.ts` chạy được: không
 * có nó, một `import … from './X.astro'` là lỗi cú pháp JS.
 */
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
