// Smoke test SSR: chạy server đã build với backend giả, kiểm hạn từng lời gọi, một lần render
// cho `/en/` và header X-Forwarded-For. Chạy sau `npm run build` (hai lệnh rời nhau).
import { spawn } from 'node:child_process';
import http from 'node:http';
import assert from 'node:assert/strict';

const STUB_PORT = 18080;
const APP_PORT = 4329;
const calls = []; // { url, xff }

const stub = http.createServer((req, res) => {
    const url = req.url ?? '';
    calls.push({ url, xff: req.headers['x-forwarded-for'] });
    const send = (status, body) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
    };
    // data-status chậm 10 s: trang phải bỏ nó sau 1,5 s thay vì chờ.
    if (url.startsWith('/api/v1/data-status')) return void setTimeout(() => send(200, {}), 10000);
    // Lỗi không được cache: lần render thứ hai của `/en/` sẽ hiện ra như một lời gọi thứ hai.
    if (url.includes('search=a2')) return send(503, { code: 'STUB_UNAVAILABLE', message: 'stub' });
    if (url.startsWith('/api/v1/market-snapshot')) return send(200, { items: [] });
    send(503, { code: 'STUB_UNAVAILABLE', message: 'stub' });
});
await new Promise((ok) => stub.listen(STUB_PORT, '127.0.0.1', ok));

const server = spawn(process.execPath, ['server.mjs'], {
    env: {
        ...process.env,
        HOST: '::1',
        PORT: String(APP_PORT),
        BACKEND_URL: `http://127.0.0.1:${STUB_PORT}`,
    },
    stdio: 'inherit',
});

const base = `http://[::1]:${APP_PORT}`;
async function get(path, headers) {
    const t0 = performance.now();
    const res = await fetch(base + path, { headers });
    const html = await res.text();
    return { status: res.status, ms: performance.now() - t0, html };
}

let failed = false;
try {
    let ready = false;
    for (let i = 0; i < 50 && !ready; i++) {
        try {
            await fetch(`${base}/healthz`);
            ready = true;
        } catch {
            await new Promise((ok) => setTimeout(ok, 200));
        }
    }
    assert.ok(ready, 'server never became ready');
    const en = {};
    for (const path of ['/?search=a1', '/en/?search=a2', '/asset/VCB', '/en/asset/VCB']) {
        const r = await get(path);
        console.log(`${path} -> ${r.status} in ${Math.round(r.ms)} ms`);
        assert.equal(r.status, 200, `${path} status`);
        assert.ok(r.ms < 2500, `${path} took ${r.ms} ms`);
        en[path] = r;
    }
    const renders = calls.filter(
        (c) => c.url.startsWith('/api/v1/market-snapshot') && c.url.includes('search=a2'),
    );
    assert.equal(renders.length, 1, `/en/ rendered ${renders.length} times`);
    assert.match(en['/en/?search=a2'].html, /<html lang="en"/);
    // Khi PUBLIC_SITE_URL được cấu hình lúc build, link ngôn ngữ vi phải trỏ về `/`.
    const vi = en['/en/?search=a2'].html.match(
        /<link rel="alternate" hreflang="vi" href="([^"]+)"/,
    );
    if (vi) assert.equal(new URL(vi[1]).pathname, '/', 'vi language link');
    // Client giả mạo X-Forwarded-For: backend phải thấy địa chỉ TCP thật, không bao giờ 6.6.6.6.
    const before = calls.length;
    const spoofed = await get('/?search=a3', { 'x-forwarded-for': '6.6.6.6' });
    assert.equal(spoofed.status, 200);
    const spoofCalls = calls.slice(before);
    assert.ok(spoofCalls.length > 0, 'spoof request made no backend call');
    for (const c of spoofCalls) {
        assert.match(
            c.xff,
            /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/,
            `spoofed XFF leaked: ${c.xff}`,
        );
    }
    assert.ok(!calls.some((c) => c.xff.includes('6.6.6.6')), '6.6.6.6 reached the backend');
    assert.ok(calls.length > 0);
    for (const c of calls) assert.ok(c.xff, `no X-Forwarded-For on ${c.url}`);
    console.log(`smoke:ssr OK (${calls.length} backend calls)`);
} catch (e) {
    failed = true;
    console.error(e);
} finally {
    server.kill();
    stub.closeAllConnections();
    stub.close();
    process.exit(failed ? 1 : 0);
}
