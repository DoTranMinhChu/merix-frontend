// Ngân sách tải (gzip, chỉ import tĩnh): `/` không quá 120 kB, `/asset/FPT` (trang mã kèm biểu đồ) và `/scan` không quá 180 kB.
// Chạy sau `npm run build`; phục vụ `dist/` ở cổng 4411 rồi dừng server của chính mình.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const PORT = 4411;
const PAGES = [
    // 250 dòng dựng sẵn: HTML thô tới 300 kB, nén tới 60 kB (proxy nén, `server.mjs` thì không).
    { path: '/', budget: 120 * 1024, html: [300_000, 60_000] },
    { path: '/asset/FPT', budget: 180 * 1024 },
    // Biểu đồ nạp chậm, sau khi bảng dùng được.
    { path: '/scan', budget: 180 * 1024 },
];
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

const pages = new Map();
try {
    for (const { path } of PAGES) {
        for (let i = 0; i < 50 && !pages.has(path); i++) {
            try {
                const res = await fetch(`${base}${path}`);
                if (res.ok) pages.set(path, await res.text());
            } catch {}
            if (!pages.has(path)) await new Promise((r) => setTimeout(r, 200));
        }
    }
} finally {
    server.kill();
}

/** Mọi file JS trang tải ngay: `<script src>`, `modulepreload`, rồi `import` tĩnh đệ quy. */
function staticFiles(html) {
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
    for (const m of html.matchAll(
        /<(?:script|link)\b[^>]*?(?:src|href)="(\/_astro\/[^"]+\.js)"/g,
    )) {
        visit(m[1]);
    }
    return seen;
}

let over = false;
for (const { path, budget, html: limits } of PAGES) {
    const html = pages.get(path);
    if (!html) {
        console.error(`Không tải được ${path}`);
        over = true;
        continue;
    }
    console.log(path);
    let total = 0;
    for (const file of staticFiles(html)) {
        const size = gzipSync(readFileSync(`dist/client${file}`)).length;
        total += size;
        console.log(`${(size / 1024).toFixed(1).padStart(7)} kB  ${file}`);
    }
    console.log(`Tổng ${path}: ${(total / 1024).toFixed(1)} kB gzip / ${budget / 1024} kB\n`);
    if (total > budget) over = true;
    if (limits) {
        const sizes = [Buffer.byteLength(html), gzipSync(html).length];
        console.log(
            `HTML ${path}: ${sizes.join(' / ')} byte (thô / gzip), tối đa ${limits.join(' / ')}\n`,
        );
        if (sizes.some((size, i) => size > limits[i])) over = true;
    }
}
process.exit(over ? 1 : 0);
