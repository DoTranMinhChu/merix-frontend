import type { AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { createPool } from './pool';
import { createServer } from './server';

const key = process.env.FORMULA_RUNNER_KEY ?? '';
if (key.length < 32) {
    console.error('FORMULA_RUNNER_KEY thiếu hoặc ngắn hơn 32 ký tự.');
    process.exitCode = 2;
} else {
    // Bản build đặt `worker.js` cạnh `main.js`.
    const entry = pathToFileURL(join(import.meta.dirname, 'worker.js'));
    // Backend chờ 3 giây: 0,8 giây trong hàng, 0,2 giây thay worker, 2 giây biên dịch.
    const pool = createPool(2, 2_000, 800, entry);
    const server = createServer({ key, run: pool.run });
    server.listen(Number(process.env.FORMULA_RUNNER_PORT || 8090), '127.0.0.1', () => {
        const { address, port } = server.address() as AddressInfo;
        console.log(JSON.stringify({ listening: `${address}:${port}` }));
    });
}
