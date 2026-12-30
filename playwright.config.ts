import { defineConfig } from '@playwright/test';

const PORT = process.env.E2E_PORT ?? '4410';
const SITE = `http://[::1]:${PORT}`;

// Chạy trên Edge có sẵn (máy không tải Chromium); phục vụ bản `dist/` đã build, nên chạy `npm run build` trước.
export default defineConfig({
    testDir: 'e2e',
    testMatch: '**/*.e2e.ts',
    workers: 1,
    // Máy đang biên dịch thứ khác thì biểu đồ lên chậm; giới hạn là yêu cầu (4 giây, 16 ms) ghi ngay trong ca.
    timeout: 60_000,
    expect: { timeout: 15_000 },
    // Trang không tiền tố theo Accept-Language: đặt tiếng Việt, `/en/...` mới là tiếng Anh.
    use: { baseURL: SITE, locale: 'vi-VN' },
    projects: [
        {
            name: 'desktop',
            testIgnore: [
                '**/terminal-phone.e2e.ts',
                '**/drawings-phone.e2e.ts',
                '**/indicators-phone.e2e.ts',
                '**/community-phone.e2e.ts',
                '**/tools-phone.e2e.ts',
            ],
            use: { channel: 'msedge', viewport: { width: 1440, height: 900 } },
        },
        {
            name: 'phone',
            testIgnore: [
                '**/terminal.e2e.ts',
                '**/drawings.e2e.ts',
                '**/indicators.e2e.ts',
                '**/indicators-perf.e2e.ts',
                '**/chart-navigation.e2e.ts',
                '**/chart-types.e2e.ts',
                '**/compare.e2e.ts',
                '**/replay.e2e.ts',
                '**/keyboard.e2e.ts',
                '**/command-palette.e2e.ts',
                '**/share-templates.e2e.ts',
                '**/settings-panel.e2e.ts',
                '**/top-bar.e2e.ts',
                '**/account.e2e.ts',
                '**/account-sync.e2e.ts',
                '**/formula.e2e.ts',
                '**/library.e2e.ts',
                '**/community.e2e.ts',
                '**/protected.e2e.ts',
                '**/scan.e2e.ts',
                '**/tester.e2e.ts',
                '**/alerts.e2e.ts',
            ],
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
        url: SITE,
        reuseExistingServer: false,
        env: {
            PORT,
            HOST: '::1',
            BACKEND_URL: process.env.BACKEND_URL ?? 'http://127.0.0.1:8080',
        },
    },
});
