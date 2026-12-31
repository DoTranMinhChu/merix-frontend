import type { AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { createChildren } from './children';
import { createCompilers } from './compilers';
import { createServer } from './server';

const key = process.env.FORMULA_RUNNER_KEY ?? '';
const sizes = {
    FORMULA_RUNNER_WORKERS: Number(process.env.FORMULA_RUNNER_WORKERS || 3),
    FORMULA_RUNNER_SCAN_PROCESSES: Number(process.env.FORMULA_RUNNER_SCAN_PROCESSES || 4),
};
const wrong = Object.entries(sizes).find(
    ([, size]) => !Number.isInteger(size) || size < 1 || size > 32,
);
if (key.length < 32) {
    console.error('FORMULA_RUNNER_KEY thiếu hoặc ngắn hơn 32 ký tự.');
    process.exitCode = 2;
} else if (wrong !== undefined) {
    console.error(`${wrong[0]} phải là số nguyên từ 1 tới 32.`);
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
        size: sizes.FORMULA_RUNNER_WORKERS,
        timeoutMs: 2_500,
        queue: 24,
        waitMs: 1_500,
        // Công thức nặng nhất trên 6.500 phiên (chín ngân sách đầy) đo được 255 MB. Trên giấy là 75 MB
        // lúc rảnh, 256 MB heap và 240 MB dãy số.
        heapMb: 256,
        rssMb: 640,
    });
    // Lô lọc mã và cảnh báo chạy hàng giây: chung nhóm thì mọi biểu đồ phải đứng chờ một lượt quét.
    // Backend chờ 32 giây: 16 giây trong hàng (một lô trước nó), 0,5 giây thay tiến trình, 15 giây chạy.
    const batches = createChildren({
        entry: at('child.js'),
        size: sizes.FORMULA_RUNNER_SCAN_PROCESSES,
        timeoutMs: 15_000,
        queue: 8,
        waitMs: 16_000,
        heapMb: 256,
        rssMb: 480,
    });
    const server = createServer({
        key,
        compile: compilers.run,
        run: (body, signal) => children.run('run', body, signal),
        scan: (body, signal) => batches.run('scan', body, signal),
        alerts: (body, signal) => batches.run('alerts', body, signal),
    });
    // Trong container thì main-service gọi từ container khác, nên phải nghe ngoài loopback.
    const host = process.env.FORMULA_RUNNER_HOST || '127.0.0.1';
    server.listen(Number(process.env.FORMULA_RUNNER_PORT || 8090), host, () => {
        const { address, port } = server.address() as AddressInfo;
        console.log(JSON.stringify({ listening: `${address}:${port}` }));
    });
}
