// Test chạy trước mỗi file test (`setupFiles` của `vitest.config.ts`): ứng dụng nạp catalog `en` ở
// `main.ts` trước khi gắn terminal, test component dựng thẳng với `locale="en"` nên nạp sẵn ở đây.
import { loadTerminalCatalog } from './index';

await loadTerminalCatalog('en');
