// Phía tiến trình con của `children.ts`. Không import gì của dự án: test chạy thẳng file này.
import { Worker } from 'node:worker_threads';

/** Việc nhận một thân, trả một giá trị mà structured clone chép được. */
export type Jobs = Readonly<Record<string, (payload: never) => unknown>>;

/**
 * Công thức chiếm luồng chính suốt lúc chạy, nên một luồng khác xem bộ nhớ của cả tiến trình và báo
 * qua stdout. Tiến trình cha không tự xem được: Node không có cách đọc bộ nhớ của tiến trình khác.
 *
 * Trên Linux, cha chết thì `ppid` đổi: tiến trình đang treo không nghe được `disconnect`, nên luồng
 * này tự giết nó. Windows không đổi `ppid`, nhưng ở đó Node cho con chết theo cha.
 */
const WATCH = `
const { workerData } = require('node:worker_threads');
const { writeSync } = require('node:fs');
const parent = process.ppid;
setInterval(() => {
    if (process.ppid !== parent) process.kill(process.pid, 'SIGKILL');
    if (process.memoryUsage.rss() > workerData) writeSync(1, '!');
}, 25);
`;

/** Tham số dòng lệnh đầu tiên là trần bộ nhớ, tính bằng byte. */
export function serve(jobs: Jobs): void {
    // Cha chết hay bỏ mình: đừng ở lại.
    process.on('disconnect', () => process.exit());
    // Việc ném lỗi thì cả tiến trình chết theo, và cha coi như mất việc đó.
    process.on('message', ([name, payload]: [string, never]) => {
        const reply = jobs[name]!(payload);
        process.send!([reply, process.memoryUsage.rss()]);
    });
    new Worker(WATCH, { eval: true, workerData: Number(process.argv[2]) }).once('online', () =>
        process.send!('ready'),
    );
}
