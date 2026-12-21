// Ngân sách tải trang mã: tổng JS (gzip) của `/asset/FPT` không quá 120 kB.
// Chạy sau `npm run build`; phục vụ `dist/` ở cổng 4411 rồi dừng server của chính mình.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const PORT = 4411;
const BUDGET = 120 * 1024;
const base = `http://[::1]:${PORT}`;

const server = spawn('node', ['server.mjs'], {
    env: {
        ...process.env,
        PORT: String(PORT),
        HOST: '::1',
        BACKEND_URL: process.env.BACKEND_URL ?? 'http://127.0.0.1:8080',
    },
    stdio: 'ignore',
});

let html = '';
try {
    for (let i = 0; i < 50 && !html; i++) {
        try {
            const res = await fetch(`${base}/asset/FPT`);
            if (res.ok) html = await res.text();
        } catch {}
        if (!html) await new Promise((r) => setTimeout(r, 200));
    }
} finally {
    server.kill();
}
if (!html) {
    console.error('Không tải được /asset/FPT');
    process.exit(1);
}

const seen = new Set();
const visit = (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    const code = readFileSync(`dist/client${path}`, 'utf8');
    // Chỉ import tĩnh (`from "./x.js"` hoặc `import "./x.js"`); `import()` nạp chậm không tính.
    for (const m of code.matchAll(/(?:\bfrom\s*|\bimport\s*)["'](\.{1,2}\/[^"']+\.js)["']/g)) {
        visit(new URL(m[1], `http://x${path}`).pathname);
    }
};
for (const m of html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="(\/_astro\/[^"]+\.js)"/g)) {
    visit(m[1]);
}

let total = 0;
for (const path of seen) {
    const size = gzipSync(readFileSync(`dist/client${path}`)).length;
    total += size;
    console.log(`${(size / 1024).toFixed(1).padStart(7)} kB  ${path}`);
}
console.log(`Tổng: ${(total / 1024).toFixed(1)} kB gzip / ${BUDGET / 1024} kB`);
process.exit(total > BUDGET ? 1 : 0);
