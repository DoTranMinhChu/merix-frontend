import { defineConfig } from '@playwright/test';

// Chạy trên Edge có sẵn (máy không tải Chromium); phục vụ bản `dist/` đã build, nên chạy `npm run build` trước.
export default defineConfig({
    testDir: 'e2e',
    testMatch: '**/*.e2e.ts',
    workers: 1,
    use: { baseURL: 'http://[::1]:4410' },
    projects: [
        { name: 'desktop', use: { channel: 'msedge', viewport: { width: 1440, height: 900 } } },
        {
            name: 'phone',
            use: {
                channel: 'msedge',
                viewport: { width: 390, height: 844 },
                hasTouch: true,
                isMobile: true,
            },
        },
    ],
    webServer: {
        command: 'node server.mjs',
        url: 'http://[::1]:4410/',
        reuseExistingServer: false,
        env: { PORT: '4410', HOST: '::1', BACKEND_URL: 'http://127.0.0.1:8080' },
    },
});
