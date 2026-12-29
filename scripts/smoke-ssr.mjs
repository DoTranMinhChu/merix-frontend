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
    // Chưa có phiên nào: trang chủ phải hiện dòng trống, không vỡ.
    if (url.startsWith('/api/v1/market-breadth'))
        return send(200, { items: [], refreshedAt: null });
    // Trang biểu đồ: FPT có giá, NOPE123 không có trên API.
    if (url === '/api/v1/market-series?symbol=FPT&limit=2')
        return send(200, {
            symbol: 'FPT',
            level: 'STOCK',
            currency: 'VND',
            prices: [
                { date: '2026-12-17', open: 1, high: 1, low: 1, close: 1, volume: 1 },
                { date: '2026-12-18', open: 1, high: 1, low: 1, close: 1, volume: 1 },
            ],
        });
    if (url === '/api/v1/market-series?symbol=NOPE123&limit=2')
        return send(404, { code: 'NOT_FOUND', message: 'stub' });
    // Trang mã VCB: hai phiên giá (một phiên thiếu mở/cao/thấp) và một dòng dự báo bị từ chối.
    if (url.startsWith('/api/v1/market-series?symbol=VCB'))
        return send(200, {
            symbol: 'VCB',
            level: 'STOCK',
            currency: 'VND',
            prices: [
                {
                    date: '2026-12-17',
                    open: null,
                    high: null,
                    low: null,
                    close: 47250,
                    volume: null,
                },
                {
                    date: '2026-12-18',
                    open: 47300,
                    high: 47500,
                    low: 46700,
                    close: 46700,
                    volume: 1200000,
                },
            ],
        });
    if (url.startsWith('/api/v1/forecasts?symbol=VCB'))
        return send(200, {
            asset: { level: 'STOCK', symbol: 'VCB', name: 'Vietcombank', exchange: 'HSX' },
            asOf: '2026-12-18T02:00:00Z',
            dataThrough: '2026-12-18',
            modelVersion: 'stub',
            validationStatus: 'NOT_VALIDATED',
            disclaimer: 'stub',
            horizons: [
                {
                    horizonSessions: 5,
                    targetDefinition: 'LOG_RETURN_ABSOLUTE_TOTAL_RETURN',
                    asOf: '2026-12-18T02:00:00Z',
                    dataThrough: '2026-12-18',
                    modelVersion: 'stub',
                    validationStatus: 'NOT_VALIDATED',
                    predictionStatus: 'ABSTAINED',
                    probabilityUp: null,
                    probabilityNotUp: null,
                    targetDate: null,
                    abstainReason: 'TARGET_SESSION_UNKNOWN',
                    evidence: null,
                },
            ],
        });
    if (url === '/api/v1/auth/login') {
        const claims = { sub: '7', email: 'a@b.test', roles: ['user'], exp: Date.now() };
        const accessToken = `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
        return send(200, { accessToken, refreshToken: 'a'.repeat(64), expiresIn: 900 });
    }
    if (url === '/api/v1/me') return send(200, { handle: 'anh', displayName: 'Ánh' });
    if (url === '/api/v1/auth/logout') return send(204, null);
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
    // Mốc của trang mã: thanh giá (trần 50.50 = 47.250 × 1,07 làm tròn xuống bước 100đ), biểu
    // đồ (khung trống có chú thích, máy chủ không vẽ), bảng dự báo, lịch sử, thống kê và bảng
    // theo dõi; không NaN ở đâu.
    for (const path of ['/asset/VCB', '/en/asset/VCB']) {
        const html = en[path].html;
        for (const mark of [
            'class="pn pbar"',
            '>46.70<',
            '>50.50<',
            'id="candle-body"',
            'id="candle-caption"',
            'data-chart="timeframe"',
            'id="forecast-board"',
            'id="reliability-body"',
            'class="pn hist-panel"',
            'class="pn stat-panel"',
            'id="watch-rows"',
        ])
            assert.ok(html.includes(mark), `${path} lacks ${mark}`);
        assert.ok(!html.includes('NaN'), `${path} prints NaN`);
    }
    // Trang chủ với độ rộng rỗng: khung độ rộng và top tăng/giảm có dòng trống, nút chọn sàn còn.
    for (const path of ['/?search=a1', '/en/?search=a2']) {
        const html = en[path].html;
        for (const mark of ['class="pn breadth-panel"', 'id="movers-body"', 'role="tablist"'])
            assert.ok(html.includes(mark), `${path} lacks ${mark}`);
        assert.ok(!html.includes('NaN'), `${path} prints NaN`);
    }
    assert.ok(en['/?search=a1'].html.includes('Chưa có số liệu phiên'), 'no empty breadth line');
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
    // Trang biểu đồ: khung terminal gắn bằng `<script src>` (CSP không cho script nội tuyến),
    // luôn noindex, thẻ "Biểu đồ" trên thanh trên; mã lạ trả 404, mã sai dạng không tới backend.
    for (const path of ['/chart/FPT', '/en/chart/FPT']) {
        const { status, html } = await get(path);
        console.log(`${path} -> ${status}`);
        assert.equal(status, 200, `${path} status`);
        for (const mark of [
            'id="terminal-root"',
            '<meta name="robots" content="noindex,nofollow">',
            'data-nav="chart"',
        ])
            assert.ok(html.includes(mark), `${path} lacks ${mark}`);
        assert.equal(html.match(/<script(?![^>]*\bsrc=)[^>]*>/g), null, `${path} inline script`);
    }
    const chartEn = (await get('/en/chart/FPT')).html;
    assert.match(chartEn, /<html lang="en"/);
    assert.ok(chartEn.includes('data-locale="en"'), '/en/chart/FPT lacks data-locale="en"');
    // Chunk của terminal: script của trang biểu đồ không thuộc layout (thanh trên dùng chung).
    const scripts = (html) => [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
    const terminalChunks = {};
    for (const path of ['/chart/FPT', '/en/chart/FPT']) {
        terminalChunks[path] = scripts((await get(path)).html).filter(
            (src) => !/Layout\.astro/.test(src),
        );
        assert.ok(terminalChunks[path].length > 0, `${path} lacks the terminal script`);
    }
    // Liên kết phải nằm trong khung báo mã lạ: thẻ "Biểu đồ" trên thanh trên cũng trỏ VNINDEX.
    // Trang 404 không tải gói terminal.
    for (const [path, href, page] of [
        ['/chart/NOPE123', '/chart/VNINDEX', '/chart/FPT'],
        ['/en/chart/NOPE123', '/en/chart/VNINDEX', '/en/chart/FPT'],
    ]) {
        const nope = await get(path);
        assert.equal(nope.status, 404, `${path} status`);
        const missing = nope.html.match(/<section class="chart-missing"[\s\S]*?<\/section>/);
        assert.ok(missing?.[0].includes(`href="${href}"`), `${path} lacks a ${href} link`);
        const loaded = scripts(nope.html).filter((src) => terminalChunks[page].includes(src));
        assert.deepEqual(loaded, [], `${path} loads the terminal bundle`);
    }
    const bad = await get('/chart/%3Cx%3E');
    assert.equal(bad.status, 404, '/chart/%3Cx%3E status');
    assert.ok(!calls.some((c) => /%3c|</i.test(c.url)), '/chart/%3Cx%3E reached the backend');

    // Trang tài khoản: form POST thật, không script nội tuyến.
    for (const path of [
        '/account/sign-in',
        '/en/account/sign-in',
        '/account/sign-up',
        '/account/forgot',
    ]) {
        const { status, html } = await get(path);
        console.log(`${path} -> ${status}`);
        assert.equal(status, 200, `${path} status`);
        assert.ok(html.includes('<form method="post"'), `${path} lacks a POST form`);
        assert.equal(html.match(/<script(?![^>]*\bsrc=)[^>]*>/g), null, `${path} inline script`);
    }
    assert.ok((await get('/en/account/sign-in')).html.includes('Sign in to MERIX'));
    const badToken = await get('/account/verify?token=zz');
    assert.equal(badToken.status, 200);
    assert.ok(badToken.html.includes('Liên kết đã hết hạn hoặc đã được dùng'), 'no TOKEN_INVALID');

    // Một lượt đăng nhập thật qua form: CSRF, cookie phiên, rồi đăng xuất.
    // Qua `localhost`, như trình duyệt: `Origin` có cổng phải khớp URL mà Astro dựng.
    const site = `http://localhost:${APP_PORT}`;
    const jar = new Map();
    const send = async (path, form) => {
        const res = await fetch(site + path, {
            method: form ? 'POST' : 'GET',
            redirect: 'manual',
            headers: {
                origin: site,
                cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
            },
            body: form && new URLSearchParams({ _csrf: jar.get('merix_csrf') ?? '', ...form }),
        });
        for (const line of res.headers.getSetCookie()) {
            const [name, value] = line.split(';')[0].split('=');
            if (value === 'deleted') jar.delete(name);
            else jar.set(name, value);
        }
        await res.text();
        return res;
    };
    await send('/account/sign-in');
    const signedIn = await send('/account/sign-in', {
        email: 'a@b.test',
        password: 'mat khau dai',
        next: '//evil.test',
    });
    assert.equal(signedIn.status, 303, 'sign-in status');
    assert.equal(signedIn.headers.get('location'), '/account');
    for (const name of ['merix_at', 'merix_rt', 'merix_me'])
        assert.ok(jar.get(name), `sign-in lacks ${name}`);
    const again = await send('/account/sign-in?next=%2Fmethodology');
    assert.equal(again.headers.get('location'), '/methodology', 'signed-in user keeps the form');
    const foreign = await fetch(`${site}/account/sign-out`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
            origin: 'https://evil.test',
            cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        },
        body: new URLSearchParams({ _csrf: jar.get('merix_csrf') }),
    });
    assert.equal(foreign.status, 403, 'cross-origin sign-out');
    assert.equal(foreign.headers.getSetCookie().length, 0, 'cross-origin sign-out sets cookies');
    const out = await send('/account/sign-out', {});
    assert.equal(out.status, 303, 'sign-out status');
    assert.equal(jar.get('merix_rt'), undefined, 'sign-out keeps merix_rt');
    assert.equal(
        (await send('/admin/login?next=%2Fadmin')).headers.get('location'),
        '/account/sign-in?next=%2Fadmin',
    );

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
