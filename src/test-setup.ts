// Chạy trước mỗi file test (`setupFiles` của `vitest.config.ts`).
import { vi } from 'vitest';
import './core/i18n/load-en';
import './core/i18n/load-page-en';
import { loadTerminalCatalog } from './terminal/i18n';

// Ứng dụng nạp catalog `en` ở `main.ts` trước khi gắn terminal; test component dựng thẳng với
// `locale="en"` nên nạp sẵn ở đây. Chữ `vi` của các phần nạp chậm cũng vậy: test đọc chữ trước khi
// chunk tới (`asset.imports.test.ts` canh để ứng dụng tự nạp đủ).
await loadTerminalCatalog('en');
await import('./terminal/i18n/vi-panels');

// Test DOM: `findBy…` và `waitFor` chờ 3 giây thay vì 1. Lần đầu nạp chunk của `lazy()` (biên dịch,
// chạy module) trên máy bận có thể quá 1 giây. Không nạp sẵn chunk ở đây: module đã nạp trong file
// này thì `vi.mock` của file test không thay được nó nữa (nhiều file mock `@merix/chart`,
// `../data/symbols`, `../watchlist/io` mà các chunk ấy import).
if (typeof document !== 'undefined') {
    const { configure } = await import('@solidjs/testing-library');
    configure({ asyncUtilTimeout: 3000 });
}

// `vi.waitFor` cũng vậy (mặc định 1 giây): khi cả bộ chạy song song, chuỗi lời hứa của một ô (nạp
// trang, nạp chunk so sánh) có lúc quá 1 giây. Ca tự đặt `timeout` thì giữ số của nó.
const waitFor = vi.waitFor;
vi.waitFor = ((callback, options) =>
    waitFor(
        callback,
        typeof options === 'number' ? options : { timeout: 3000, ...options },
    )) as typeof vi.waitFor;
