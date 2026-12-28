// Chạy trước mỗi file test (`setupFiles` của `vitest.config.ts`).
import { loadTerminalCatalog } from './terminal/i18n';

// Ứng dụng nạp catalog `en` ở `main.ts` trước khi gắn terminal; test component dựng thẳng với
// `locale="en"` nên nạp sẵn ở đây.
await loadTerminalCatalog('en');

// Test DOM: `findBy…` và `waitFor` chờ 3 giây thay vì 1. Lần đầu nạp chunk của `lazy()` (biên dịch,
// chạy module) trên máy bận có thể quá 1 giây. Không nạp sẵn chunk ở đây: module đã nạp trong file
// này thì `vi.mock` của file test không thay được nó nữa (nhiều file mock `@merix/chart`,
// `../data/symbols`, `../watchlist/io` mà các chunk ấy import).
if (typeof document !== 'undefined') {
    const { configure } = await import('@solidjs/testing-library');
    configure({ asyncUtilTimeout: 3000 });
}
