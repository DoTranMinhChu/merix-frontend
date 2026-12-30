// Smoke test SSR: chạy server đã build với backend giả, kiểm hạn từng lời gọi, một lần render
// cho `/en/` và header X-Forwarded-For. Chạy sau `npm run build` (hai lệnh rời nhau).
import { spawn } from 'node:child_process';
import http from 'node:http';
import assert from 'node:assert/strict';
import { library } from './smoke-library.mjs';

const STUB_PORT = 18080;
const APP_PORT = 4329;
const calls = []; // { url, xff }
let me = { handle: 'anh', displayName: 'Ánh' };
/** Câu trả lời hỏng của `/auth/refresh`: `[mã, thân]`. */
let refreshFails = null;

const stub = http.createServer((req, res) => {
    const url = req.url ?? '';
    calls.push({ url, xff: req.headers['x-forwarded-for'] });
    const send = (status, body) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
    };
    // Đồng bộ chậm: để một lần đăng nhập hay đăng xuất chen vào giữa.
    if (url === '/api/v1/me/sync') return void setTimeout(() => send(200, {}), 1000);
    if (url === '/api/v1/auth/refresh' && refreshFails) return send(...refreshFails);
    if (url === '/api/v1/auth/refresh')
        return send(200, { ...tokens(), refreshToken: 'd'.repeat(64) });
    // data-status chậm 10 s: trang phải bỏ nó sau 1,5 s thay vì chờ.
    if (url.startsWith('/api/v1/data-status')) return void setTimeout(() => send(200, {}), 10000);
    // Lỗi không được cache: lần render thứ hai của `/en/` sẽ hiện ra như một lời gọi thứ hai.
    if (url.includes('search=a2')) return send(503, { code: 'STUB_UNAVAILABLE', message: 'stub' });
    if (url.startsWith('/api/v1/market-snapshot')) return send(200, { items: [] });
    // Chưa có phiên nào: trang chủ phải hiện dòng trống, không vỡ.
    if (url.startsWith('/api/v1/market-board'))
        return send(200, {
            tradingDate: null,
            foreignDate: null,
            refreshedAt: null,
            totalAssets: 0,
            market: {
                valueVnd: null,
                foreignNetVnd: null,
                advancers: 0,
                decliners: 0,
                unchanged: 0,
            },
            sectors: [],
            items: [],
            disclaimer: 'stub',
        });
    // Trang mã: FPT và VCB có giá, NOPE123 không có trên API.
    if (url === '/api/v1/symbol-overview/FPT?' || url === '/api/v1/symbol-overview/FPT')
        return send(200, overview('FPT', 'Công ty Cổ phần FPT'));
    if (url.startsWith('/api/v1/symbol-overview/VCB'))
        return send(200, overview('VCB', 'Vietcombank'));
    if (url.startsWith('/api/v1/symbol-overview/NOPE123'))
        return send(404, { code: 'NOT_FOUND', message: 'stub' });
    // Một kỳ có số, một kỳ bị từ chối.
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
                    predictionStatus: 'LIVE',
                    probabilityUp: 0.46,
                    probabilityNotUp: 0.54,
                    targetDate: '2026-12-25',
                    abstainReason: null,
                    evidence: null,
                },
                {
                    horizonSessions: 21,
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
    if (req.method === 'POST' && url.startsWith('/api/v1/auth/') && !url.endsWith('/logout')) {
        let raw = '';
        req.on('data', (chunk) => (raw += chunk));
        return void req.on('end', () => {
            const body = JSON.parse(raw);
            if (url.endsWith('/login'))
                return body.email === 'new@b.test'
                    ? send(403, { code: 'EMAIL_NOT_VERIFIED' })
                    : send(200, tokens());
            if (url.endsWith('/verify-email'))
                return body.password === 'sai mat khau'
                    ? send(400, { code: 'PASSWORD_WRONG' })
                    : send(200, tokens());
            if (url.endsWith('/reset-password')) return send(200, tokens());
            if (body.email === 'limit@b.test') return send(429, { code: 'RATE_LIMITED' });
            send(202, {});
        });
    }
    if (url === '/api/v1/me') {
        const account = () => send(200, { email: 'a@b.test', role: 'admin', ...me });
        if (req.method !== 'PATCH') return account();
        let raw = '';
        req.on('data', (chunk) => (raw += chunk));
        return void req.on('end', () => {
            me = { ...me, ...JSON.parse(raw) };
            account();
        });
    }
    if (url === '/api/v1/me/password') {
        let raw = '';
        req.on('data', (chunk) => (raw += chunk));
        return void req.on('end', () => {
            const { currentPassword } = JSON.parse(raw);
            if (currentPassword === 'sai mat khau') return send(400, { code: 'PASSWORD_WRONG' });
            if (currentPassword === 'da doi noi khac') return send(409, { code: 'CONFLICT' });
            if (currentPassword === 'thu qua nhieu') return send(429, { code: 'RATE_LIMITED' });
            const next = tokens();
            send(200, { ...next, accessToken: `${next.accessToken}2` });
        });
    }
    if (url === '/api/v1/auth/logout') return send(204, null);
    // `/admin/users`: một người khác, và lệnh khoá bị từ chối vì là admin cuối.
    if (url.startsWith('/api/v1/admin/users?'))
        return send(200, {
            edges: [
                {
                    node: {
                        appUserId: 9,
                        email: 'b@b.test',
                        handle: 'binh',
                        displayName: 'Bình',
                        isActive: true,
                        role: 'admin',
                        emailVerifiedAt: null,
                        createdAt: '2026-12-01T00:00:00Z',
                    },
                    cursor: 'c9',
                },
            ],
            pageInfo: { hasNextPage: true },
        });
    if (url === '/api/v1/admin/user-locks/9')
        return send(400, { code: 'LAST_ACTIVE_ADMIN', message: 'stub' });
    // `/admin/protected`: mã nguồn có thẻ HTML, và một sổ ghi đã bị sửa.
    if (url === '/api/v1/admin/source-reads')
        return send(200, {
            slug: 'song_lon',
            version: '1.0.0',
            author: 'binh',
            source: 'bimat_smoke = close * 0.7391\n<script>bimat_smoke</script>',
        });
    if (url.startsWith('/api/v1/admin/indicator-audit?'))
        return send(200, {
            items: [
                {
                    sequence: 8,
                    at: '2026-12-29T02:00:00Z',
                    actor: 'anh',
                    action: 'SOURCE_READ',
                    slug: 'song_lon',
                    version: '1.0.0',
                    versionId: 12,
                    detail: { reason: 'Kiểm tra báo cáo sao chép số 12' },
                },
            ],
            intact: false,
            nextBefore: 8,
        });
    if (library(url, send)) return;
    send(503, { code: 'STUB_UNAVAILABLE', message: 'stub' });
});
/** Tổng quan của một cổ phiếu HOSE: tham chiếu 47.250đ nên giá trần 50.500đ. */
function overview(symbol, name) {
    const session = (date, close, changePct, tone) => ({
        date,
        close,
        changePct,
        tone,
        volume: 1200000,
        valueVnd: 56000000000,
        foreignNetVnd: null,
        propNetVnd: null,
    });
    return {
        symbol,
        name,
        level: 'STOCK',
        exchange: 'HSX',
        sector: '8300',
        quote: {
            tradingDate: '2026-12-18',
            close: 46700,
            changePct: -1.164,
            tone: 'DOWN',
            reference: 47250,
            ceiling: 50500,
            floor: 43950,
            valueVnd: 56000000000,
            volume: 1200000,
            foreignNetVnd: null,
            foreignDate: null,
            yearLow: 40000,
            yearHigh: 60000,
        },
        sessions: [
            session('2026-12-18', 46700, -1.164, 'DOWN'),
            session('2026-12-17', 47250, 0, 'FLAT'),
        ],
        news: [
            {
                publishedAt: '2026-12-18T07:20:00Z',
                timeKnown: true,
                title: 'Tin smoke',
                source: 'stub.test',
                url: 'https://stub.test/tin',
            },
        ],
        disclaimer: 'stub',
    };
}
function tokens() {
    const claims = { sub: '7', email: 'a@b.test', roles: ['user'], exp: Date.now() };
    const accessToken = `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
    // Mỗi lượt một refresh token như backend thật: token đã đăng xuất không được cấp lại.
    return { accessToken, refreshToken: String(calls.length).padStart(64, '0'), expiresIn: 900 };
}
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
    // Trang mã đọc được khi không có script: tiêu đề, dãy số, dự báo, các phiên, tin; không NaN.
    for (const path of ['/asset/VCB', '/en/asset/VCB']) {
        const html = en[path].html;
        for (const mark of [
            'VCB, Vietcombank, 46.70, −1.16%',
            '50.50',
            'data-table="forecast"',
            'data-table="sessions"',
            'https://stub.test/tin',
            'id="terminal-root"',
        ])
            assert.ok(html.includes(mark), `${path} lacks ${mark}`);
        assert.ok(!html.includes('NaN'), `${path} prints NaN`);
    }
    // Địa chỉ cũ của trang biểu đồ.
    for (const [path, to] of [
        ['/chart/fpt?x=1', '/asset/FPT?x=1'],
        ['/en/chart/FPT', '/en/asset/FPT'],
        ['/asset/fpt', '/asset/FPT'],
    ]) {
        const res = await fetch(base + path, { redirect: 'manual' });
        assert.equal(res.status, 301, `${path} status`);
        assert.equal(res.headers.get('location'), to, `${path} location`);
    }
    // Mã sai dạng ở địa chỉ cũ: trang 404 có lối ra, không chuyển hướng.
    for (const [path, marks] of [
        ['/chart/FPT%20VCB', ['<html lang="vi"', 'href="/asset/VNINDEX"']],
        ['/en/chart/FPT%20VCB', ['<html lang="en"', 'href="/en/asset/VNINDEX"']],
    ]) {
        const res = await fetch(base + path, { redirect: 'manual' });
        assert.equal(res.status, 404, `${path} status`);
        const html = await res.text();
        for (const mark of marks) assert.ok(html.includes(mark), `${path} lacks ${mark}`);
    }
    // Trang chủ chưa có phiên nào thì có đủ khung và một dòng nói vậy; tìm lỗi thì nói là lỗi.
    for (const [path, marks] of [
        ['/?search=a1', ['id="board"', 'role="tablist"', 'Chưa có số liệu phiên nào.']],
        ['/en/?search=a2', ['class="strip"', 'role="alert"', 'Reload']],
    ]) {
        const html = en[path].html;
        for (const mark of marks) assert.ok(html.includes(mark), `${path} lacks ${mark}`);
        assert.ok(!html.includes('NaN'), `${path} prints NaN`);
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
    // Terminal gắn bằng `<script src>` (CSP không cho script nội tuyến). Trang được lập chỉ mục, có
    // thanh đầu trang chung; mã lạ trả 404, mã sai dạng không tới backend.
    for (const path of ['/asset/FPT', '/en/asset/FPT']) {
        const { status, html } = await get(path);
        console.log(`${path} -> ${status}`);
        assert.equal(status, 200, `${path} status`);
        for (const mark of ['id="terminal-root"', 'data-nav="market"'])
            assert.ok(html.includes(mark), `${path} lacks ${mark}`);
        assert.ok(!html.includes('name="robots"'), `${path} is noindex`);
        assert.equal(html.match(/<script(?![^>]*\bsrc=)[^>]*>/g), null, `${path} inline script`);
    }
    const chartEn = (await get('/en/asset/FPT')).html;
    assert.match(chartEn, /<html lang="en"/);
    assert.ok(chartEn.includes('data-locale="en"'), '/en/asset/FPT lacks data-locale="en"');
    // Chunk của terminal: script của trang biểu đồ không thuộc layout (thanh trên, bản dịch dùng chung).
    const scripts = (html) => [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
    const terminalChunks = {};
    for (const path of ['/asset/FPT', '/en/asset/FPT']) {
        terminalChunks[path] = scripts((await get(path)).html).filter(
            (src) => !/(Layout|EnglishTexts)\.astro/.test(src),
        );
        assert.ok(terminalChunks[path].length > 0, `${path} lacks the terminal script`);
    }
    // Thư viện chỉ báo: có dữ liệu, không thấy gì, đã bị gỡ, không có, backend lỗi.
    for (const [path, status, mark] of [
        ['/library', 200, 'href="/indicator/rsi_plus"'],
        ['/en/library', 200, 'href="/en/indicator/rsi_plus"'],
        ['/library?q=khongco', 200, 'Không tìm thấy chỉ báo nào.'],
        ['/library?q=loi', 503, 'role="alert"'],
        ['/indicator/rsi_plus', 200, 'href="/asset/VNINDEX#add=11"'],
        ['/en/indicator/rsi_plus', 200, 'href="/en/asset/VNINDEX#fork=11"'],
        [
            '/indicator/dong_tien_lon_theo_phien_va_khoi_luong_a',
            200,
            'import dong_tien_lon_theo_phien_va_khoi_luong_a@1.2.0 as ',
        ],
        ['/indicator/da_an', 200, 'Tác giả đã gỡ khỏi thư viện'],
        ['/indicator/da_go', 410, 'Chỉ báo này đã bị gỡ khỏi MERIX.'],
        ['/indicator/khong_co_that', 404, 'Không tìm thấy chỉ báo này.'],
        ['/indicator/loi_may_chu', 503, 'role="alert"'],
        // Bình luận và tiểu sử là chữ thuần; chỉ địa chỉ https thành liên kết.
        ['/indicator/rsi_plus', 200, '&lt;b&gt;smoke&lt;/b&gt;'],
        ['/indicator/rsi_plus', 200, 'rel="nofollow ugc noopener noreferrer"'],
        ['/indicator/dong_tien_lon_theo_phien_va_khoi_luong_a', 200, 'Chưa tải được bình luận.'],
        ['/u/anh_nguyen', 200, '&lt;i&gt;smoke&lt;/i&gt;'],
        ['/en/u/anh_nguyen', 200, 'Followers: 2'],
        ['/u/bi_khoa', 410, 'role="alert"'],
        ['/u/khong_co_that', 404, 'role="alert"'],
    ]) {
        const r = await get(path);
        console.log(`${path} -> ${r.status}`);
        assert.equal(r.status, status, `${path} status`);
        assert.ok(r.html.includes(mark), `${path} lacks ${mark}`);
        assert.ok(/<h1[\s>]/.test(r.html), `${path} lacks <h1>`);
        assert.ok(r.html.includes('data-nav="library"'), `${path} lacks the library tab`);
        assert.equal(r.html.match(/<script(?![^>]*\bsrc=)[^>]*>/g), null, `${path} inline script`);
    }
    assert.ok(en['/asset/VCB'].html.includes('href="/library"'), 'top bar lacks /library');
    // Lọc mã: chưa có phiên nào thì nói vậy, vẫn còn danh sách điều kiện; biểu đồ không tải ngay.
    for (const [path, mark] of [
        ['/scan', 'Chưa có số liệu phiên nào.'],
        ['/en/scan?c=mine', 'href="?c=rsi30"'],
    ]) {
        const { status, html } = await get(path);
        console.log(`${path} -> ${status}`);
        assert.equal(status, 200, `${path} status`);
        assert.ok(html.includes(mark), `${path} lacks ${mark}`);
        assert.ok(html.includes('value="mine"'), `${path} lacks the own condition`);
        assert.equal(html.match(/<script(?![^>]*\bsrc=)[^>]*>/g), null, `${path} inline script`);
    }

    // Thông báo và kiểm duyệt cần đăng nhập.
    for (const path of ['/notifications', '/admin/moderation']) {
        const res = await fetch(base + path, { redirect: 'manual' });
        assert.equal(res.status, 303, `${path} status`);
        assert.equal(
            res.headers.get('location'),
            `/account/sign-in?next=${encodeURIComponent(path)}`,
        );
    }

    // CSP riêng của file script: worker chạy công thức chỉ theo header này.
    const chunk = await fetch(base + terminalChunks['/asset/FPT'][0]);
    assert.equal(chunk.headers.get('content-security-policy'), "default-src 'none'", 'script CSP');
    // Liên kết phải nằm trong khung báo mã lạ.
    // Trang 404 không tải gói terminal.
    for (const [path, href, page] of [
        ['/asset/NOPE123', '/asset/VNINDEX', '/asset/FPT'],
        ['/en/asset/NOPE123', '/en/asset/VNINDEX', '/en/asset/FPT'],
    ]) {
        const nope = await get(path);
        assert.equal(nope.status, 404, `${path} status`);
        const missing = nope.html.match(/<div class="chart-missing"[\s\S]*?<\/div>/);
        assert.ok(missing?.[0].includes(`href="${href}"`), `${path} lacks a ${href} link`);
        // Chữ tiếng Anh nằm ở mọi trang tiếng Anh, kể cả trang báo lỗi.
        const loaded = scripts(nope.html).filter(
            (src) => terminalChunks[page].includes(src) && !src.includes('/EnglishTexts.'),
        );
        assert.deepEqual(loaded, [], `${path} loads the terminal bundle`);
    }
    const bad = await get('/asset/%3Cx%3E');
    assert.equal(bad.status, 404, '/asset/%3Cx%3E status');
    assert.ok(!calls.some((c) => /%3c|</i.test(c.url)), '/asset/%3Cx%3E reached the backend');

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
        res.html = await res.text();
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

    // Các nhánh POST còn lại của trang tài khoản.
    const shows = (res, text, what) => {
        assert.equal(res.status, 200, `${what} status`);
        assert.ok(res.html.includes(text), `${what} lacks "${text}"`);
    };
    const token = 'b'.repeat(64);
    const account = {
        email: 'c@b.test',
        handle: 'anh_nt',
        displayName: 'Ánh',
        password: 'mat khau dai',
        locale: 'vi',
    };
    shows(await send('/account/sign-up', account), 'Đã gửi thư tới c@b.test', 'sign-up');
    const invalid = await send('/account/sign-up', { ...account, handle: 'admin' });
    shows(invalid, 'được giữ cho hệ thống', 'sign-up reserved handle');
    assert.match(
        invalid.html,
        /<input[^>]*id="handle"[^>]*autofocus|<input[^>]*autofocus[^>]*id="handle"/,
    );
    shows(
        await send('/account/sign-up', { action: 'resend', email: 'c@b.test' }),
        'thư mới đã được gửi',
        'resend',
    );
    const unverified = await send('/account/sign-in?next=%2Fmethodology', {
        email: 'new@b.test',
        password: 'mat khau dai',
    });
    shows(unverified, 'value="resend"', 'EMAIL_NOT_VERIFIED');
    assert.ok(unverified.html.includes('/account/sign-up?next=%2Fmethodology'), 'next dropped');
    const wrong = await send('/account/verify', { token, password: 'sai mat khau' });
    shows(wrong, 'không khớp với lần đăng ký gần nhất', 'PASSWORD_WRONG');
    assert.ok(wrong.html.includes(`value="${token}"`), 'PASSWORD_WRONG drops the token');
    const lost = await send('/account/verify');
    shows(lost, 'Hãy mở lại liên kết trong thư', 'verify without token');
    assert.ok(lost.html.includes('value="resend"'), 'verify without token lacks resend');
    assert.ok(lost.html.includes('href="/account/sign-in"'), 'verify without token lacks sign-in');
    shows(await send('/account/reset'), 'Hãy mở lại liên kết trong thư', 'reset without token');
    shows(
        await send('/account/verify', { action: 'resend', email: 'c@b.test' }),
        'thư mới đã được gửi',
        'resend from verify',
    );
    shows(
        await send('/account/forgot', { email: 'c@b.test' }),
        'thư đặt lại mật khẩu đã được gửi',
        'forgot',
    );
    shows(
        await send('/account/forgot', { email: 'limit@b.test' }),
        'value="limit@b.test"',
        'forgot keeps the email',
    );
    shows(
        await send('/account/reset', { token, password: 'mat khau dai', confirm: 'khac' }),
        'Hai mật khẩu không khớp',
        'reset mismatch',
    );
    for (const [path, form, notice] of [
        ['/account/verify', { token, password: 'mat khau dai' }, 'verified'],
        [
            '/en/account/reset',
            { token, password: 'new password 1', confirm: 'new password 1' },
            'reset',
        ],
    ]) {
        const done = await send(path, form);
        const prefix = path.startsWith('/en/') ? '/en' : '';
        assert.equal(done.status, 303, `${path} status`);
        assert.equal(done.headers.get('location'), `${prefix}/account?notice=${notice}`);
        assert.ok(jar.get('merix_rt'), `${path} sets no session`);
        await send('/account/sign-out', {});
    }

    // Request chậm của phiên cũ xong sau khi người khác đăng nhập hay sau khi đăng xuất: không
    // được gửi cookie phiên nào, cả giá trị cũ lẫn lệnh xoá.
    for (const [index, path, form] of [
        ['7', '/account/reset', { token, password: 'mat khau dai', confirm: 'mat khau dai' }],
        ['8', '/account/sign-out', {}],
    ]) {
        jar.clear();
        await send('/account/sign-in');
        jar.set('merix_rt', index.repeat(64));
        const slow = fetch(`${site}/api/account/sync`, {
            headers: { cookie: `merix_rt=${index.repeat(64)}`, 'x-merix-account': '7' },
        });
        await new Promise((ok) => setTimeout(ok, 300));
        assert.equal((await send(path, form)).status, 303, `${path} during a slow request`);
        const late = await slow;
        assert.equal(late.status, 200, 'slow sync');
        assert.deepEqual(late.headers.getSetCookie(), [], `slow request across ${path}`);
    }

    // Không hỏi được backend về phiên: trang nói là chưa rõ (không phải đã đăng xuất), proxy trả 503,
    // cookie còn nguyên, và khi backend sống lại thì đăng nhập lại như cũ.
    for (const [digit, ...fails] of [
        ['5', 503, { code: 'STUB_UNAVAILABLE' }],
        ['6', 200, null],
    ]) {
        refreshFails = fails;
        jar.clear();
        jar.set('merix_rt', digit.repeat(64));
        for (const path of ['/methodology', '/asset/FPT', '/account/sign-in']) {
            const page = await send(path);
            assert.equal(page.status, 200, `${path} without an answer`);
            assert.ok(page.html.includes('data-session="unknown"'), `${path} lacks the mark`);
            assert.ok(!page.html.includes('data-account'), `${path} has data-account`);
            assert.equal(page.headers.get('cache-control'), 'private, no-store', path);
        }
        assert.equal((await send('/api/account/sync')).status, 503, 'sync without an answer');
        assert.ok(jar.get('merix_rt'), 'no answer deletes merix_rt');
        refreshFails = null;
        const back = await send('/methodology');
        assert.ok(back.html.includes('data-account="7"'), 'session does not come back');
        assert.ok(!back.html.includes('data-session'), 'the mark stays');
    }
    jar.clear();
    await send('/account/sign-in');

    // Vào bằng `[::1]`, như e2e: form cùng nguồn vẫn qua.
    const csrf = 'c'.repeat(64);
    const loopback = await fetch(`${base}/account/forgot`, {
        method: 'POST',
        headers: { origin: base, cookie: `merix_csrf=${csrf}` },
        body: new URLSearchParams({ _csrf: csrf, email: 'c@b.test' }),
    });
    assert.equal(loopback.status, 200, '[::1] form POST');

    // Ô tài khoản trên thanh trên, `/account` và `/admin/users`.
    for (const [path, href] of [
        ['/asset/VCB', '/account/sign-in?next=%2Fasset%2FVCB'],
        ['/en/asset/VCB', '/en/account/sign-in?next=%2Fen%2Fasset%2FVCB'],
    ]) {
        assert.ok(en[path].html.includes(`href="${href}"`), `${path} lacks ${href}`);
        assert.ok(!en[path].html.includes('data-account'), `${path} has data-account`);
    }
    // Token trong địa chỉ trang đặt lại không được chép sang liên kết đăng nhập.
    const reset = (await get(`/account/reset?token=${'a'.repeat(64)}`)).html;
    assert.ok(reset.includes('href="/account/sign-in"'), 'reset page leaks its token into next');
    const keepsNext = (await get('/account/sign-up?next=%2Fmethodology')).html;
    assert.match(
        keepsNext,
        /class="btn btn-secondary account"[^>]*href="\/account\/sign-in\?next=%2Fmethodology"/,
        'top bar drops next on account pages',
    );
    const anon = await fetch(`${site}/account`, { redirect: 'manual' });
    assert.equal(anon.status, 303, 'signed-out /account status');
    assert.equal(anon.headers.get('location'), '/account/sign-in?next=%2Faccount');
    const text = async (path, form) => {
        const res = await send(path, form);
        assert.equal(res.status, 200, `${path} status`);
        return res.html;
    };

    // Thiếu `merix_me`: mở `/account` là ghi lại.
    await send('/account/sign-in', { email: 'a@b.test', password: 'mat khau dai' });
    jar.delete('merix_me');
    const account7 = await text('/account');
    for (const mark of [
        'data-account="7"',
        'href="/account"',
        'data-sync-status',
        'data-local-backup',
        'data-sign-out',
    ])
        assert.ok(account7.includes(mark), `/account lacks ${mark}`);
    assert.equal(account7.match(/<script(?![^>]*\bsrc=)[^>]*>/g), null, '/account inline script');
    const savedName = () => JSON.parse(Buffer.from(jar.get('merix_me') ?? '', 'base64url'));
    assert.ok(jar.get('merix_me'), '/account does not repair merix_me');
    assert.equal(savedName().handle, 'anh');

    // Lưu hồ sơ: `merix_me` và thanh trên đổi theo.
    const renamed = await text('/account', {
        action: 'profile',
        handle: 'anh_moi',
        displayName: 'Ánh Mới',
    });
    assert.ok(renamed.includes('Đã lưu.'), 'profile not saved');
    assert.ok(renamed.includes('>@anh_moi<'), 'top bar keeps the old handle');
    assert.equal(savedName().handle, 'anh_moi', 'merix_me keeps the old handle');

    // Đổi mật khẩu: lỗi thì giữ nguyên cookie, được thì thay cả cặp token.
    const change = (currentPassword) =>
        text('/account', {
            action: 'password',
            currentPassword,
            password: 'mat khau moi 1',
            confirm: 'mat khau moi 1',
        });
    const session = () => [jar.get('merix_at'), jar.get('merix_rt')];
    for (const [current, shown] of [
        ['sai mat khau', 'Mật khẩu hiện tại không đúng.'],
        ['da doi noi khac', 'Mật khẩu vừa được đổi ở nơi khác.'],
        ['thu qua nhieu', 'Bạn thử quá nhiều lần.'],
    ]) {
        const before = session();
        assert.ok((await change(current)).includes(shown), `password change lacks "${shown}"`);
        assert.deepEqual(session(), before, `${current}: the session changed`);
    }
    const [oldAccess, oldRefresh] = session();
    assert.ok((await change('mat khau dai')).includes('Đã đổi mật khẩu.'), 'password unchanged');
    assert.notEqual(jar.get('merix_at'), oldAccess, 'merix_at kept');
    assert.notEqual(jar.get('merix_rt'), oldRefresh, 'merix_rt kept');

    const claims = { sub: '7', email: 'a@b.test', roles: ['admin'], exp: Date.now() };
    jar.set('merix_at', `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`);
    assert.ok((await text('/en/account')).includes('href="/en/admin"'), 'admin link drops /en');
    const users = await text('/admin/users?q=binh');
    assert.ok(users.includes('@binh'), '/admin/users lacks the row');
    assert.ok(users.includes('after=c9'), '/admin/users lacks the next page link');
    assert.ok(
        calls.some(
            (c) => c.url.startsWith('/api/v1/admin/users?') && c.url.includes('search=binh'),
        ),
        'search term not sent',
    );
    const locked = await text('/admin/users', {
        action: 'lock',
        userId: '9',
        locked: 'true',
        email: 'b@b.test',
    });
    assert.ok(locked.includes('quản trị viên đang hoạt động cuối cùng'), 'no LAST_ACTIVE_ADMIN');

    // Mã nguồn ẩn chỉ có trong câu trả lời của lần POST, dạng chữ, không vào bộ đệm nào.
    const read = await send('/admin/protected', {
        versionId: '12',
        reason: 'Kiểm tra báo cáo sao chép số 12',
    });
    assert.equal(read.status, 200, '/admin/protected POST status');
    assert.match(read.headers.get('cache-control') ?? '', /no-store/, 'hidden source is cacheable');
    assert.ok(read.html.includes('bimat_smoke = close * 0.7391'), 'hidden source not shown');
    assert.ok(!read.html.includes('<script>bimat_smoke'), 'hidden source not escaped');
    const reopened = await text('/admin/protected');
    assert.ok(!reopened.includes('bimat_smoke'), 'a GET shows hidden source');
    assert.ok(reopened.includes('Sổ ghi không còn khớp'), 'a broken ledger is not announced');
    assert.ok(reopened.includes('before=8'), '/admin/protected lacks the older entries link');
    assert.ok(
        reopened.includes('?versionId=12#read-source'),
        'no link from the ledger to the form',
    );
    assert.equal(
        reopened.match(/<script(?![^>]*\bsrc=)[^>]*>/g),
        null,
        '/admin/protected inline script',
    );
    jar.clear();

    // Cách viết đường dẫn lạ: hoặc không phục vụ, hoặc đi đủ các cổng. `http.request` gửi nguyên
    // văn, còn `fetch` tự chuẩn hoá `\` và `.`.
    const raw = (method, path, { headers, body = [], agent } = {}) =>
        new Promise((ok, fail) => {
            const req = http.request(
                { host: '::1', port: APP_PORT, method, path, headers, agent },
                (res) => {
                    res.resume();
                    res.on('end', () => ok({ status: res.statusCode, headers: res.headers }));
                },
            );
            req.on('error', fail);
            for (const chunk of body) req.write(chunk);
            req.end();
        });
    const post = { origin: base, 'content-type': 'application/x-www-form-urlencoded' };
    const beforePaths = calls.length;
    for (const [path, getStatus, postStatus] of [
        ['//account', 404, 404],
        ['//account/sign-in', 404, 404],
        ['/account//sign-in', 404, 404],
        ['/\\account/sign-in', 404, 404],
        ['/en//account', 404, 404],
        ['//en/admin/users', 404, 404],
        ['//admin/users', 404, 404],
        ['//api/account/sync', 404, 404],
        ['/api//account/sync', 404, 404],
        ['/ACCOUNT', 404, 404],
        ['/%2561ccount', 404, 404],
        ['/%61ccount', 303, 403],
        ['/./account', 303, 403],
        ['/account/', 303, 403],
        ['/en/%61dmin/users', 303, 403],
        // Mã hoá hai lần: `next()` giải mã thêm một lần sau khi middleware đã so đường dẫn.
        ['/en/%2561ccount/sign-in', 404, 404],
        ['/en/%25%36%31ccount/sign-in', 404, 404],
        ['/en/%2561dmin/users', 404, 404],
    ]) {
        const got = [
            (await raw('GET', path)).status,
            (await raw('POST', path, { headers: post, body: ['x=1'] })).status,
        ];
        assert.deepEqual(got, [getStatus, postStatus], `GET, POST ${path}`);
    }
    assert.equal(calls.length, beforePaths, 'a path spelling reached the backend');

    // Proxy của lọc mã, kiểm thử, cảnh báo: chỉ các đường của nó, và cảnh báo thì phải có phiên.
    for (const [path, status] of [
        ['/api/tools/alerts', 401],
        ['/api/tools/alert-fires', 401],
        ['/api/tools/admin/users', 404],
        ['/api/tools/scans/..%2f..%2fadmin%2fusers', 404],
    ])
        assert.equal((await raw('GET', path)).status, status, `GET ${path}`);
    assert.equal(calls.length, beforePaths, 'a tools path reached the backend');
    for (const method of ['GET', 'POST'])
        assert.equal(
            (await raw(method, '/%61pi/account/sync', { headers: post })).status,
            (await raw(method, '/api/account/sync', { headers: post })).status,
            `${method} /%61pi/account/sync`,
        );

    // Thân chunked quá trần: 413 đóng kết nối, request sau của cùng agent vẫn chạy.
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const big = await raw('POST', '/account/sign-in', {
        agent,
        headers: { ...post, cookie: `merix_csrf=${csrf}` },
        body: Array(64).fill('a'.repeat(4096)),
    });
    assert.equal(big.status, 413, 'chunked oversized form');
    assert.equal(big.headers.connection, 'close', '413 keeps the connection');
    assert.equal((await raw('GET', '/healthz', { agent })).status, 200, 'request after 413');
    agent.destroy();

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
