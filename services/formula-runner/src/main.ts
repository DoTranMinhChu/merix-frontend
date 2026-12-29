import type { AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { createChildren } from './children';
import { createCompilers } from './compilers';
import { createServer } from './server';

const key = process.env.FORMULA_RUNNER_KEY ?? '';
const workers = Number(process.env.FORMULA_RUNNER_WORKERS || 3);
if (key.length < 32) {
    console.error('FORMULA_RUNNER_KEY thiếu hoặc ngắn hơn 32 ký tự.');
    process.exitCode = 2;
} else if (!Number.isInteger(workers) || workers < 1 || workers > 32) {
    console.error('FORMULA_RUNNER_WORKERS phải là số nguyên từ 1 tới 32.');
    process.exitCode = 2;
} else {
    // Bản build đặt `worker.js` và `child.js` cạnh `main.js`.
    const at = (file: string) => pathToFileURL(join(import.meta.dirname, file));
    // Backend chờ 3 giây: 0,8 giây trong hàng, 0,2 giây thay worker, 2 giây biên dịch.
    const compilers = createCompilers(2, 2_000, 800, at('worker.js'));
    // Nhóm riêng: hàng chạy đầy không cản việc đăng bài. Backend chờ 4,3 giây: 1,5 giây trong hàng,
    // 0,3 giây thay tiến trình, 2,5 giây chạy (ngân sách trong công thức là 2 giây).
    const children = createChildren({
        entry: at('child.js'),
        size: workers,
        timeoutMs: 2_500,
        queue: 24,
        waitMs: 1_500,
        // Công thức nặng nhất trên 6.500 phiên (chín ngân sách đầy) đo được 255 MB. Trên giấy là 75 MB
        // lúc rảnh, 256 MB heap và 240 MB dãy số.
        heapMb: 256,
        rssMb: 640,
    });
    const server = createServer({
        key,
        compile: compilers.run,
        run: (body, signal) => children.run('run', body, signal),
    });
    server.listen(Number(process.env.FORMULA_RUNNER_PORT || 8090), '127.0.0.1', () => {
        const { address, port } = server.address() as AddressInfo;
        console.log(JSON.stringify({ listening: `${address}:${port}` }));
    });
}
