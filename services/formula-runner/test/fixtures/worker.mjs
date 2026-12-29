// Worker giả: nói cùng giao thức với `src/worker.ts`, và hỏng theo đúng chữ nhận được.
import { parentPort } from 'node:worker_threads';

parentPort.on('message', (source) => {
    if (source === 'crash') throw new Error('bí mật trong thông báo lỗi');
    if (source === 'null') throw null;
    if (source === 'hang') for (;;);
    if (source === 'hold') return;
    if (source === 'memory') for (const kept = []; ;) kept.push([kept.length]);
    if (source === 'complex') {
        parentPort.postMessage({ ok: false, reason: 'TOO_COMPLEX', diagnostics: [] });
        return;
    }
    // `env` cho thấy worker không đọc được biến môi trường của tiến trình.
    parentPort.postMessage({ ok: true, ir: { source, env: Object.keys(process.env) } });
});
parentPort.postMessage('ready');
