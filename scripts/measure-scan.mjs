// Đo lọc mã trên backend và dịch vụ công thức đang chạy, so với bảng mục tiêu của kế hoạch 6a.
// Chạy lúc máy rảnh và không có lượt nạp giá:
//   node scripts/measure-scan.mjs scans [số lượt]   lọc mã và biểu đồ của người khác lúc đang lọc
//   node scripts/measure-scan.mjs alerts            200 cảnh báo trên 100 mã; ghi giá, nên cần DB test
//                                                   (`E2E_TEST_DB`, `PSQL`, `BACKEND_URL`: xem e2e/testDb.ts)
// Cần `DEV_MAIL_INBOX=1` ở backend. Lượt đầu chỉ đo được "lần đầu sau khi dữ liệu đổi" khi backend chưa
// giữ bản nến của giá hiện tại; dòng đó in kèm bộ nhớ tăng thêm để biết nó có phải dựng hay không.
import { spawn } from 'node:child_process';
import os from 'node:os';

const BACKEND = new URL(process.env.BACKEND_URL ?? 'http://127.0.0.1:8080');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(BACKEND.hostname))
    throw new Error(`only against a local backend, not ${BACKEND.host}`);
const RUNNER_PORT = process.env.FORMULA_RUNNER_PORT ?? '8090';
const [MODE, ROUNDS] = [process.argv[2] ?? 'scans', Number(process.argv[3] ?? 5)];
const POLL_MS = 250;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const ms = (value) => `${Math.round(value)} ms`;

async function call(method, path, { body, token } = {}) {
    for (;;) {
        const res = await fetch(`${BACKEND.origin}/api/v1/${path}`, {
            method,
            headers: {
                'Content-Type': 'application/json',
                ...(token && { Authorization: `Bearer ${token}` }),
            },
            ...(body && { body: JSON.stringify(body) }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok) return data;
        // Hạn mức chung theo địa chỉ, không phải của lọc mã: chờ, và số đo của lượt này sẽ dài hẳn ra.
        if (res.status !== 429 || method !== 'GET')
            throw new Error(`${method} ${path.split('?')[0]}: ${res.status} ${data?.code ?? ''}`);
        console.warn('  (429: chờ hạn mức chung)');
        await sleep(1000);
    }
}

let made = 0;
/** Mỗi tài khoản có 20 lượt quét mới mỗi 10 phút. */
async function account() {
    const id = Date.now() + made++;
    const [email, password] = [`e2e-${id}@merix.local`, `Mật khẩu ${id}`];
    const who = { email, password, handle: `e2e${id.toString(36)}`, displayName: 'Đo lọc mã' };
    await call('POST', 'auth/signup', { body: { ...who, locale: 'vi' } });
    for (;;) {
        const { items } = await call('GET', `dev/outbox?to=${encodeURIComponent(email)}`);
        const token = items.map((mail) => /token=([0-9a-f]{64})/.exec(mail.bodyText)?.[1])[0];
        if (token) {
            const pair = await call('POST', 'auth/verify-email', { body: { token, password } });
            return { email, token: pair.accessToken };
        }
        await sleep(200);
    }
}

/** Mẫu "RSI dưới một mức" với mức lẻ chưa ai dùng, nên không trúng bộ đệm. */
const fresh = () => {
    const level = 30 + ((Date.now() + made++) % 1e6) / 1e8;
    const source = `indicator("Screener")\nfilter(rsi(close, 14) < ${level})\ncolumn("RSI", rsi(close, 14))\n`;
    return { target: { source }, params: {}, timeframe: '1D', within: 1 };
};

/** Từ lúc bấm tới lúc có kết quả. */
async function scan(token, request = fresh()) {
    const start = performance.now();
    let status = await call('POST', 'scans', { body: request, token });
    while (status.state === 'QUEUED' || status.state === 'RUNNING') {
        await sleep(POLL_MS);
        status = await call('GET', `scans/${status.scanId}`, { token });
    }
    if (status.state !== 'DONE') throw new Error(`scan ${status.state} ${status.reason}`);
    return { took: performance.now() - start, status, request };
}

async function bars() {
    const start = performance.now();
    await call('GET', 'chart/FPT/bars?limit=500');
    return performance.now() - start;
}

/** Bộ nhớ riêng (MB) của tiến trình nghe ở hai cổng, và của mọi con của dịch vụ công thức. */
function watchMemory() {
    const script = `
$main = (Get-NetTCPConnection -State Listen -LocalPort ${BACKEND.port})[0].OwningProcess
$runner = (Get-NetTCPConnection -State Listen -LocalPort ${RUNNER_PORT})[0].OwningProcess
while ($true) {
  $kids = @((Get-CimInstance Win32_Process -Filter "ParentProcessId=$runner").ProcessId)
  $m = (Get-Process -Id $main).PrivateMemorySize64
  $r = (Get-Process -Id (@($runner) + $kids) -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum
  "$([math]::Round($m/1MB)) $([math]::Round($r/1MB))"
  Start-Sleep -Milliseconds 700
}`;
    const child = spawn('powershell', ['-NoProfile', '-Command', script]);
    const seen = [];
    child.stdout.on('data', (chunk) => {
        for (const line of String(chunk).trim().split(/\r?\n/)) {
            const [main, runner] = line.split(' ').map(Number);
            if (runner) seen.push({ main, runner });
        }
    });
    return {
        stop: () => child.kill(),
        async now() {
            const before = seen.length;
            while (seen.length < before + 2) await sleep(100);
            return seen.at(-1);
        },
        peak: () => ({
            main: Math.max(...seen.map((each) => each.main)),
            runner: Math.max(...seen.map((each) => each.runner)),
        }),
    };
}

/** Phần trăm CPU của cả máy từ lúc gọi tới lúc gọi hàm trả về. */
function cpu() {
    const sum = () =>
        os.cpus().reduce(
            (all, { times }) => ({
                idle: all.idle + times.idle,
                total: all.total + Object.values(times).reduce((a, b) => a + b, 0),
            }),
            { idle: 0, total: 0 },
        );
    const start = sum();
    return () => {
        const end = sum();
        return `${Math.round(100 - (100 * (end.idle - start.idle)) / (end.total - start.total))}%`;
    };
}

/**
 * 200 cảnh báo trên 100 mã, tất cả tới hạn cùng lúc. Vòng nền chạy mỗi 60 giây và không báo lúc bắt đầu:
 * một cảnh báo duy nhất được xét trước cho biết nhịp của nó (sai số là thời gian xét một cảnh báo).
 */
async function measureAlerts() {
    const db = await import('../e2e/testDb.ts');
    if (db.testDbMissing) throw new Error(db.testDbMissing);
    const people = [];
    for (let i = 0; i < 4; i++) people.push(await account());
    const probe = await account();
    db.checkTestDb(probe.email);
    db.cleanTestDb();
    try {
        const symbols = db.liquidSymbols(100);
        const charts = await Promise.all(
            symbols.map((symbol) => call('GET', `chart/${symbol}/bars?limit=30`)),
        );
        const midnight = (date) => Date.parse(`${date}T00:00:00+07:00`);
        // Mỗi mã hai cảnh báo. Mỗi người 50: 20 công thức (trần), 15 mức giá, 15 đường xiên.
        const input = (n) => {
            const { symbol, priceBasis, bars } = charts[n % 100];
            const [first, last] = [bars[0], bars.at(-1)];
            const level = last.close / 1000;
            const shared = { symbol, level: null, priceBasis, geometry: null, target: null };
            const rest = { params: {}, plotId: null, repeat: true, expiresOn: null, message: '' };
            const place = Math.floor(n / 4) % 50;
            if (place < 20) {
                const source = `indicator("A")\nfilter(close > sma(close, ${10 + place}) and rsi(close, 14) > ${20 + n / 10})\n`;
                return {
                    ...shared,
                    ...rest,
                    kind: 'FORMULA',
                    condition: null,
                    target: { source },
                    label: `Công thức ${n}`,
                };
            }
            if (place < 35)
                return {
                    ...shared,
                    ...rest,
                    kind: 'PRICE',
                    condition: 'CROSS_UP',
                    level: level * 1.01,
                    label: 'Giá đóng cửa',
                };
            const anchors = [first, last].map(({ date }, i) => ({
                time: midnight(date),
                price: level * (1.005 + i / 200),
            }));
            const geometry = { anchors, flat: false, log: false };
            return {
                ...shared,
                ...rest,
                kind: 'DRAWING',
                condition: 'CROSS_UP',
                geometry,
                label: 'Đường xu hướng',
            };
        };
        for (let n = 0; n < 200; n++)
            await call('POST', 'me/alerts', { body: input(n), token: people[n % 4].token });
        const probed = { ...input(20 * 4), symbol: 'VNINDEX', priceBasis: null, level: 1 };
        await call('POST', 'me/alerts', {
            body: { ...probed, condition: 'ABOVE' },
            token: probe.token,
        });
        db.addSession(['VNINDEX'], 1.03);
        while (db.firesOf(probe.email).length === 0) await sleep(500);
        const beat = db.firesOf(probe.email)[0].at;
        const busy = cpu();
        const added = Date.now();
        const session = db.addSession(symbols, 1.03);
        const emails = people.map(({ email }) => email);
        const checked = async () => {
            for (;;) {
                const { left, last } = db.pendingAlerts(session, emails);
                if (left === 0) return last;
                await sleep(1000);
            }
        };
        const last = await checked();
        const start = beat + Math.ceil((added - beat) / 60_000) * 60_000;
        const fires = people.flatMap(({ email }) => db.firesOf(email));
        console.log(
            `200 cảnh báo trên 100 mã: vòng xét mất ${ms(last - start)}; ` +
                `${fires.length} lần báo; CPU cả lúc chờ ${busy()}`,
        );
        const twice = db.recheckAlerts(emails);
        await checked();
        const again = people.flatMap(({ email }) => db.firesOf(email));
        console.log(
            `xét lại ${twice} cảnh báo trên cùng phiên: ${again.length - fires.length} lần báo mới`,
        );
    } finally {
        db.cleanTestDb();
    }
}

async function measureScans() {
    const memory = watchMemory();
    try {
        const idle = cpu();
        const before = await memory.now();
        await sleep(3000);
        console.log(
            `trước khi đo: CPU ${idle()}; main-service ${before.main} MB, dịch vụ công thức ${before.runner} MB`,
        );
        const { token } = await account();

        const first = await scan(token);
        const { status } = first;
        const built = (await memory.now()).main - before.main;
        console.log(
            `lượt đầu: ${ms(first.took)}; ${status.total} mã, ${status.rows.length} thoả, ` +
                `${status.failed} lỗi, phiên ${status.session}; main-service thêm ${built} MB`,
        );

        const busy = cpu();
        const warm = [];
        for (let i = 0; i < ROUNDS; i++) warm.push(await scan(token));
        const took = warm.map((each) => each.took);
        console.log(
            `nến đã nạp: ${took.map(ms).join(', ')}; trung vị ${ms(median(took))}; CPU ${busy()}`,
        );

        const cached = [];
        for (let i = 0; i < 10; i++) cached.push((await scan(token, warm[0].request)).took);
        console.log(
            `trúng bộ đệm: trung vị ${ms(median(cached))}, chậm nhất ${ms(Math.max(...cached))}`,
        );

        const others = [await account(), await account(), await account()];
        const three = cpu();
        const together = await Promise.all(others.map((each) => scan(each.token)));
        console.log(
            `ba lượt cùng lúc: ${together.map((each) => ms(each.took)).join(', ')}; CPU ${three()}`,
        );

        await bars();
        const quiet = [];
        for (let i = 0; i < 20; i++) quiet.push(await bars());
        let running = true;
        const scans = (async () => {
            for (let i = 0; i < 3; i++) await scan(token);
        })().finally(() => (running = false));
        const during = [];
        while (running) {
            during.push(await bars());
            await sleep(100);
        }
        await scans;
        const [calm, loaded] = [median(quiet), median(during)];
        console.log(
            `/chart/FPT/bars: rảnh ${ms(calm)}, trong lúc quét ${ms(loaded)} (${during.length} lần), ` +
                `gấp ${(loaded / calm).toFixed(2)} lần`,
        );
        const peak = memory.peak();
        console.log(
            `bộ nhớ cao nhất: main-service ${peak.main} MB (thêm ${peak.main - before.main}), ` +
                `dịch vụ công thức và các con ${peak.runner} MB (thêm ${peak.runner - before.runner})`,
        );
    } finally {
        memory.stop();
    }
}

console.log(
    `${new Date().toLocaleString('vi-VN')} | ${os.cpus()[0].model}, ${os.cpus().length} luồng, ` +
        `${Math.round(os.totalmem() / 2 ** 30)} GB, còn trống ${(os.freemem() / 2 ** 30).toFixed(1)} GB`,
);
await (MODE === 'alerts' ? measureAlerts() : measureScans());
