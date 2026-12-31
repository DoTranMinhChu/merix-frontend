// Tiến trình con giả: chạy bằng đúng `src/serve.ts`, và hỏng theo tên việc.
import { serve } from '../../src/serve.ts';

const MB = 1_000_000;
const kept = [];
const block = (mb) => new Float64Array((mb * MB) / 8).fill(1);

serve({
    echo: (payload) => ({ payload, pid: process.pid, env: process.env, argv: process.execArgv }),
    // Hỏng theo đúng chữ nhận được.
    compile: (source) => {
        if (source === 'crash') throw new Error('bí mật trong thông báo lỗi');
        if (source === 'hang') for (;;);
        if (source === 'memory') for (const huge = []; ;) huge.push(huge.length + 0.5);
        return { ok: true, ir: { source } };
    },
    reply: () => Buffer.from('{"ok":true}'),
    refuse: () => null,
    crash: () => {
        throw new Error('bí mật trong thông báo lỗi');
    },
    hang: () => {
        for (;;);
    },
    // Quá trần heap của V8.
    array: () => {
        for (const huge = []; ;) huge.push(huge.length + 0.5);
    },
    // Ngoài heap của V8: chỉ trần bộ nhớ của tiến trình thấy được.
    outside: () => {
        for (;;) kept.push(block(10));
    },
    leave: (mb) => {
        kept.push(block(mb));
        return process.pid;
    },
    eval: () => new Function('return 1')(),
});
