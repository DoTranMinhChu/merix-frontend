import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import type { Worker } from 'node:worker_threads';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { build } from 'vite';
import type { CompileReply } from '../src/compile';
import { createChildren, type ChildOptions } from '../src/children';
import { createCompilers, MAX_QUEUE } from '../src/compilers';
import type { Pool } from '../src/pool';
import { alertsBytes } from '../src/alerts';
import { scanBytes } from '../src/scan';
import { MAX_FRAME_BYTES, MAX_RUN_BYTES, createServer } from '../src/server';
import { bodyOf, CHART_BARS, frame, stored } from './fixtures/programs';

const KEY = 'k'.repeat(32);
const TOO_COMPLEX = { ok: false, reason: 'TOO_COMPLEX', diagnostics: [] };
const FIXTURE = new URL('./fixtures/worker.mjs', import.meta.url);

type Compilers = Pool<string, CompileReply>;

const cleanups: (() => unknown)[] = [];
let lines: string[] = [];

beforeEach(() => {
    lines = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => void lines.push(line));
});
afterEach(async () => {
    for (const clean of cleanups.splice(0).reverse()) await clean();
    vi.restoreAllMocks();
});

/** `waitMs` rộng: máy bận nạp worker chậm thì test không được đỏ vì thế. */
function pool(size: number, timeoutMs: number, entry = FIXTURE, waitMs = 30_000): Compilers {
    const made = createCompilers(size, timeoutMs, waitMs, entry);
    cleanups.push(() => made.close());
    return made;
}

type Service = Parameters<typeof createServer>[0];
async function listen(
    compile: Service['compile'],
    run: Service['run'] = () => Promise.reject(new Error('must not run')),
    frames: Pick<Service, 'scan' | 'alerts'> = { scan: run, alerts: run },
): Promise<string> {
    const server = createServer({ key: KEY, compile, run, ...frames });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    cleanups.push(() => {
        server.close();
        server.closeAllConnections();
    });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const post = (base: string, body: BodyInit, key: string | null = KEY, path = '/compile') =>
    fetch(base + path, {
        method: 'POST',
        body,
        headers: key === null ? {} : { 'x-merix-runner-key': key },
    });
const compile = (base: string, source: string) => post(base, JSON.stringify({ source }));
const run = (base: string, body: BodyInit, key: string | null = KEY) =>
    post(base, body, key, '/run');

describe('http', () => {
    const never = vi.fn(() => Promise.reject(new Error('must not run')));

    it('401 without the right key, before anything else', async () => {
        const base = await listen(never);
        for (const key of [null, '', 'k'.repeat(31), 'x'.repeat(32), `${KEY}k`]) {
            expect((await post(base, '{"source":"x"}', key)).status).toBe(401);
            expect((await post(base, '{"source":"x"}', key, '/other')).status).toBe(401);
        }
        expect(never).not.toHaveBeenCalled();
    });

    it('404 for any other path or method', async () => {
        const base = await listen(never);
        expect((await post(base, '{"source":"x"}', KEY, '/other')).status).toBe(404);
        const get = await fetch(`${base}/compile`, { headers: { 'x-merix-runner-key': KEY } });
        expect(get.status).toBe(404);
    });

    it('413 for a body of 201 kB, declared or streamed', async () => {
        const base = await listen(never);
        const body = JSON.stringify({ source: 'x'.repeat(201_000 - 13) });
        expect(body.length).toBe(201_000);
        expect((await post(base, body)).status).toBe(413);

        const streamed = await fetch(`${base}/compile`, {
            method: 'POST',
            body: new Blob([body]).stream(),
            headers: { 'x-merix-runner-key': KEY },
            duplex: 'half',
        } as RequestInit);
        expect(streamed.status).toBe(413);
        expect(never).not.toHaveBeenCalled();
    });

    it('400 for a body that is not { source: string }', async () => {
        const base = await listen(never);
        const bodies = ['{"source": bi_mat', '', 'null', '[]', '{}', '{"source":1}'];
        for (const body of bodies) expect((await post(base, body)).status, body).toBe(400);
        // Byte không phải UTF-8 bị từ chối, không âm thầm thành ký tự khác.
        const broken = Buffer.concat([
            Buffer.from('{"source":"'),
            Buffer.from([0xff]),
            Buffer.from('"}'),
        ]);
        expect((await post(base, broken)).status).toBe(400);
        expect(never).not.toHaveBeenCalled();
    });

    it('one JSON log line per request, with neither source nor key', async () => {
        const base = await listen((source) =>
            source === 'bi_mat_no'
                ? Promise.reject(new RangeError(source))
                : Promise.resolve(TOO_COMPLEX as CompileReply),
        );
        const good = '{"source":"bi_mat"}';
        expect((await post(base, good)).status).toBe(200);
        expect((await post(base, '{"source": bi_mat')).status).toBe(400);
        expect((await post(base, good, 'bi_mat')).status).toBe(401);
        expect((await compile(base, 'bi_mat_no')).status).toBe(503);

        await vi.waitFor(() => expect(lines).toHaveLength(4));
        expect(lines.map((line) => JSON.parse(line))).toEqual([
            { status: 200, ms: expect.any(Number), bytes: good.length },
            { status: 400, ms: expect.any(Number), bytes: 17, error: 'SyntaxError' },
            { status: 401, ms: expect.any(Number), bytes: 0 },
            { status: 503, ms: expect.any(Number), bytes: 22, error: 'RangeError' },
        ]);
        expect(lines.join()).not.toContain('bi_mat');
        expect(lines.join()).not.toContain(KEY);
    });
});

// Tiến trình con giả làm việc mang tên đúng bằng thân nhận được.
describe('/run', { timeout: 40_000 }, () => {
    const children = (over: Partial<ChildOptions> = {}): Service['run'] => {
        const made = createChildren({
            entry: new URL('./fixtures/child.mjs', import.meta.url),
            size: 1,
            timeoutMs: 20_000,
            queue: 1,
            waitMs: 30_000,
            heapMb: 64,
            rssMb: 260,
            ...over,
        });
        cleanups.push(() => made.close());
        return (body, signal) => made.run(body.toString(), null, signal);
    };
    const HEAVY = '{"ok":false,"reason":"HEAVY","sealedCalls":[]}';
    const unused = () => Promise.reject(new Error('must not compile'));

    it('401 and 413 before anything runs', async () => {
        const never = vi.fn(() => Promise.reject(new Error('must not run')));
        const base = await listen(unused, never);
        for (const key of [null, '', 'x'.repeat(32)])
            expect((await run(base, 'reply', key)).status).toBe(401);
        expect((await run(base, Buffer.alloc(MAX_RUN_BYTES + 1))).status).toBe(413);
        expect(never).not.toHaveBeenCalled();
        const whole = vi.fn((body: Buffer) => Promise.resolve(Buffer.from(String(body.length))));
        const wide = await listen(unused, whole);
        expect(await (await run(wide, Buffer.alloc(MAX_RUN_BYTES))).text()).toBe('12000000');
    });

    it('passes the bytes of the answer on, and 400 for a body the child refuses', async () => {
        const base = await listen(unused, children());
        const good = await run(base, 'reply');
        expect([good.status, good.headers.get('content-type')]).toEqual([200, 'application/json']);
        expect(await good.text()).toBe('{"ok":true}');
        const bad = await run(base, 'refuse');
        expect([bad.status, await bad.text()]).toEqual([400, '{"code":"BAD_REQUEST"}']);
    });

    it('a run that hangs or exhausts memory is HEAVY and the next one works', async () => {
        const base = await listen(unused, children({ timeoutMs: 1_000 }));
        for (const bad of ['hang', 'outside', 'crash']) {
            const reply = await run(base, bad);
            expect([bad, reply.status, await reply.text()]).toEqual([bad, 200, HEAVY]);
            expect(await (await run(base, 'reply')).text()).toBe('{"ok":true}');
        }
        expect(lines.join()).not.toContain('bí mật');
    });

    it('/scan and /alerts: 401, 404 and 413 before a child sees anything', async () => {
        const never = vi.fn(() => Promise.reject(new Error('must not run')));
        const base = await listen(unused, never);
        const whole = vi.fn((body: Buffer) => Promise.resolve(Buffer.from(String(body.length))));
        const wide = await listen(unused, never, { scan: whole, alerts: whole });
        for (const path of ['/scan', '/alerts']) {
            expect((await post(base, 'reply', 'x'.repeat(32), path)).status).toBe(401);
            const headers = { 'x-merix-runner-key': KEY };
            expect((await fetch(base + path, { headers })).status).toBe(404);
            const over = await post(base, Buffer.alloc(MAX_FRAME_BYTES + 1), KEY, path);
            expect(over.status).toBe(413);
            const full = await post(wide, Buffer.alloc(MAX_FRAME_BYTES), KEY, path);
            expect(await full.text()).toBe('8000000');
        }
        expect(never).not.toHaveBeenCalled();
    });

    it('/scan and /alerts: 400 for a frame cut short or lying about its length', async () => {
        const base = await listen(unused, undefined, {
            scan: (body) => Promise.resolve(scanBytes(body)),
            alerts: (body) => Promise.resolve(alertsBytes(body)),
        });
        const root = { source: 'indicator("C")\ncolumn("C", close)', imports: [] };
        const head = { root, params: {}, timeframe: '1D', within: 1, alerts: [] };
        const good = frame(head, { FPT: CHART_BARS });
        const lying = Buffer.from(good.toString('latin1').replace(':700}', ':701}'), 'latin1');
        for (const path of ['/scan', '/alerts']) {
            expect((await post(base, new Uint8Array(good), KEY, path)).status).toBe(200);
            for (const bad of [good.subarray(0, -8), good.subarray(0, 30), lying]) {
                const reply = await post(base, new Uint8Array(bad), KEY, path);
                expect([reply.status, await reply.text()]).toEqual([400, '{"code":"BAD_REQUEST"}']);
            }
        }
    });

    it('a batch that exhausts memory does not stop the service, and says so', async () => {
        const batch = children();
        const base = await listen(pool(1, 5_000).run, undefined, { scan: batch, alerts: batch });
        const scanned = await post(base, 'array', KEY, '/scan');
        expect([scanned.status, await scanned.text()]).toEqual([
            200,
            '{"ok":false,"reason":"CRASHED","sealedCalls":[]}',
        ]);
        expect((await compile(base, 'x')).status).toBe(200);
        // Không biết cảnh báo nào trong lô làm sập: cả lô không có câu trả lời.
        const checked = await post(base, 'outside', KEY, '/alerts');
        expect([checked.status, await checked.text()]).toEqual([500, '{"code":"CRASHED"}']);
        expect(await (await post(base, 'reply', KEY, '/scan')).text()).toBe('{"ok":true}');
    });

    it('a full run queue still compiles', async () => {
        const base = await listen(pool(1, 5_000).run, children());
        await run(base, 'reply');
        const client = new AbortController();
        const hold = (body: string) =>
            fetch(`${base}/run`, {
                method: 'POST',
                body,
                headers: { 'x-merix-runner-key': KEY },
                signal: client.signal,
            }).catch(() => 'left');
        const held = [hold('hang'), hold('hang')];
        await vi.waitFor(async () => {
            const full = await run(base, 'refuse');
            expect([full.status, await full.text()]).toEqual([503, '{"code":"BUSY"}']);
        });
        expect((await compile(base, 'x')).status).toBe(200);

        // Người gọi bỏ đi: việc đang chạy dừng, việc đang chờ rời hàng.
        client.abort();
        expect(await Promise.all(held)).toEqual(['left', 'left']);
        await vi.waitFor(async () => expect((await run(base, 'reply')).status).toBe(200), {
            timeout: 10_000,
        });
        expect(lines).toContain('{"child":"CANCELLED"}');
        expect(lines.join()).not.toContain('TIMEOUT');
    });

    it('a job that waited too long is 503', async () => {
        const base = await listen(unused, children({ waitMs: 300 }));
        await vi.waitFor(async () => expect((await run(base, 'reply')).status).toBe(200), {
            timeout: 20_000,
        });
        const client = new AbortController();
        const running = fetch(`${base}/run`, {
            method: 'POST',
            body: 'hang',
            headers: { 'x-merix-runner-key': KEY },
            signal: client.signal,
        }).catch(() => 'left');
        await new Promise((done) => setTimeout(done, 100));
        expect((await run(base, 'reply')).status).toBe(503);
        client.abort();
        expect(await running).toBe('left');
    });
});

describe('pool', () => {
    it('a crashed worker answers TOO_COMPLEX and the next request works', async () => {
        const base = await listen(pool(1, 5_000).run);
        expect(await (await compile(base, 'crash')).json()).toEqual(TOO_COMPLEX);
        const next = await compile(base, 'after');
        expect(next.status).toBe(200);
        expect(await next.json()).toMatchObject({ ok: true, ir: { source: 'after' } });
        expect(lines.join()).not.toContain('bí mật');
    });

    it('a hung worker is killed and everything queued behind it is answered', async () => {
        const { run } = pool(1, 500);
        const replies = await Promise.all(['hang', 'a', 'hang', 'b'].map((source) => run(source)));
        expect(replies).toMatchObject([
            TOO_COMPLEX,
            { ir: { source: 'a' } },
            TOO_COMPLEX,
            { ir: { source: 'b' } },
        ]);
    });

    it('a worker out of memory costs its own request only', async () => {
        const { run } = pool(1, 30_000);
        expect(await run('memory')).toEqual(TOO_COMPLEX);
        expect(lines).toEqual(['{"worker":"ERR_WORKER_OUT_OF_MEMORY"}']);
        expect(await run('after')).toMatchObject({ ok: true });
    }, 40_000);

    it('a worker that says TOO_COMPLEX is replaced', async () => {
        const { run } = pool(1, 5_000);
        expect(await Promise.all([run('complex'), run('after')])).toMatchObject([
            TOO_COMPLEX,
            { ir: { source: 'after' } },
        ]);
    });

    it('a worker cannot read the environment of the service', async () => {
        expect(await pool(1, 5_000).run('x')).toMatchObject({ ir: { env: [] } });
    });

    it('503 when the queue is full', async () => {
        const made = pool(1, 60_000);
        await made.run('ready');
        const waiting = ['hold', ...Array<string>(MAX_QUEUE).fill('queued')].map((source) =>
            made.run(source).catch((error: Error) => error.message),
        );
        const base = await listen(made.run);
        const full = await compile(base, 'one too many');
        expect(full.status).toBe(503);
        expect(await full.json()).toEqual({ code: 'BUSY' });

        await made.close();
        expect(await Promise.all(waiting)).toEqual([TOO_COMPLEX, ...Array(MAX_QUEUE).fill('BUSY')]);
    });

    it('a worker that never starts is BUSY, not the formula being too complex', async () => {
        const made = pool(1, 5_000, new URL('./fixtures/missing.mjs', import.meta.url));
        await expect(made.run('x')).rejects.toThrow('BUSY');
    });

    it('a worker that throws null costs its own request only', async () => {
        const { run } = pool(1, 5_000);
        expect(await run('null')).toEqual(TOO_COMPLEX);
        expect(lines).toEqual(['{"worker":"unknown"}']);
        expect(await run('after')).toMatchObject({ ok: true });
    });

    it('a request that waited too long is BUSY, one that is running is not', async () => {
        const made = pool(1, 60_000, FIXTURE, 300);
        // Worker đầu có thể nạp lâu hơn 300 ms trên máy bận.
        await vi.waitFor(() => made.run('ready'), { timeout: 10_000 });
        const running = made.run('hold');
        await expect(made.run('waiting')).rejects.toThrow('BUSY');
        await made.close();
        expect(await running).toEqual(TOO_COMPLEX);
    });

    it('a client that leaves gives its place in the queue back', async () => {
        const made = pool(1, 60_000);
        await made.run('ready');
        const waiting = ['hold', ...Array<string>(MAX_QUEUE - 1).fill('queued')].map((source) =>
            made.run(source).catch(() => 'refused'),
        );
        const replies: Promise<CompileReply>[] = [];
        const base = await listen((source, signal) => {
            const reply = made.run(source, signal);
            replies.push(reply);
            return reply;
        });
        const client = new AbortController();
        const request = fetch(`${base}/compile`, {
            method: 'POST',
            body: '{"source":"queued"}',
            headers: { 'x-merix-runner-key': KEY },
            signal: client.signal,
        });
        await vi.waitFor(() => expect(replies).toHaveLength(1));
        client.abort();
        await expect(request).rejects.toThrow();
        await expect(replies[0]).rejects.toThrow('BUSY');

        const next = made.run('next').catch(() => 'refused');
        expect(
            await Promise.race([next, new Promise((done) => setImmediate(done, 'queued'))]),
        ).toBe('queued');
        await made.close();
        await Promise.all(waiting);
    });

    it('starts no worker after close, however many had failed to load', async () => {
        const started: Worker[] = [];
        const count = (worker: Worker) => void started.push(worker);
        process.on('worker', count);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        cleanups.push(() => {
            process.off('worker', count);
            vi.useRealTimers();
        });
        const made = pool(2, 5_000, new URL('./fixtures/missing.mjs', import.meta.url));
        await new Promise(setImmediate);
        expect(started).toHaveLength(2);
        await Promise.all(
            started.map((worker) => new Promise((done) => worker.once('exit', done))),
        );

        await made.close();
        vi.advanceTimersByTime(60_000);
        await new Promise(setImmediate);
        expect(started).toHaveLength(2);
    });
});

// Bản đóng gói thật, trong tiến trình riêng: chỉ ở đây `main.ts` và `worker.ts` mới chạy cùng nhau.
describe('the built service', () => {
    let dir = '';
    beforeAll(async () => {
        dir = await mkdtemp(join(tmpdir(), 'merix-runner-'));
        await build({
            configFile: 'services/formula-runner/vite.config.ts',
            logLevel: 'silent',
            build: { outDir: dir, emptyOutDir: true },
        });
    }, 60_000);
    afterAll(() => rm(dir, { recursive: true, force: true }));

    const start = (key?: string, over: Record<string, string> = {}) => {
        const { FORMULA_RUNNER_KEY: _, ...env } = process.env;
        const child = spawn(process.execPath, [join(dir, 'main.js')], {
            env: {
                ...env,
                FORMULA_RUNNER_PORT: '0',
                ...(key && { FORMULA_RUNNER_KEY: key }),
                ...over,
            },
        });
        cleanups.push(() => child.kill());
        return child;
    };

    it('exits with 2 when the key is missing or short, without printing it', async () => {
        for (const key of [undefined, 'k'.repeat(31)]) {
            const child = start(key);
            let printed = '';
            child.stdout.on('data', (chunk) => (printed += chunk));
            child.stderr.on('data', (chunk) => (printed += chunk));
            expect(await once(child, 'close')).toEqual([2, null]);
            expect(printed).toContain('FORMULA_RUNNER_KEY');
            expect(printed).not.toContain('kkk');
        }
    }, 30_000);

    it('listens on 127.0.0.1 and compiles in its own worker', async () => {
        const child = start(KEY);
        const [line] = await once(createInterface({ input: child.stdout }), 'line');
        const { listening } = JSON.parse(line);
        expect(listening).toMatch(/^127\.0\.0\.1:\d+$/);
        const reply = await compile(`http://${listening}`, 'indicator("A")\nplot(close)');
        expect(await reply.json()).toMatchObject({ ok: true, tokenCount: 9, overlay: false });
    }, 30_000);

    it('runs a hidden program in its own child, and never logs source, ir or JSON error text', async () => {
        const child = start(KEY, { FORMULA_RUNNER_WORKERS: '1' });
        let printed = '';
        child.stdout.on('data', (chunk) => (printed += chunk));
        child.stderr.on('data', (chunk) => (printed += chunk));
        const [line] = await once(createInterface({ input: child.stdout }), 'line');
        const base = `http://${JSON.parse(line).listening}`;

        const source = 'indicator("H")\nbimat_4c1d = close * 0.7391\nplot(ema(bimat_4c1d, 5))';
        const programs = [stored(5, source, { sealed: true })];
        const body = JSON.stringify(bodyOf({ root: { programId: 5 }, programs }));
        // Dịch vụ nghe trước khi tiến trình con nạp xong; máy bận thì vài lần đầu là 503.
        const text = await vi.waitFor(
            async () => {
                const reply = await run(base, body);
                expect(reply.status).toBe(200);
                return reply.text();
            },
            { timeout: 20_000 },
        );
        const { ok, sealedCalls, result } = JSON.parse(text);
        expect({ ok, sealedCalls }).toEqual({ ok: true, sealedCalls: [{ id: 5, args: '[]' }] });
        expect(Object.keys(result).sort()).toEqual(['causal', 'output', 'times']);
        expect(result.output.plots[0].values).toHaveLength(700);
        expect(text).not.toMatch(/bimat|0\.7391|stats|elapsedMs/);

        // Chương trình trước không còn: `id` của nó là một `id` lạ với việc sau.
        const again = await run(base, JSON.stringify(bodyOf({ root: { programId: 5 } })));
        expect(await again.json()).toEqual({ ok: false, reason: 'FAILED', sealedCalls: [] });
        const draft = { source: `${source}\nplot(bimat_none)`, imports: [] };
        const wrong = await run(base, JSON.stringify(bodyOf({ root: draft })));
        expect(await wrong.json()).toMatchObject({ reason: 'SOURCE', at: { line: 4 } });
        const broken = await run(base, '{"root": {"source": bimat_4c1d 0.7391');
        expect([broken.status, await broken.text()]).toEqual([400, '{"code":"BAD_REQUEST"}']);

        await vi.waitFor(() => expect(printed).toContain('"status":400'));
        expect(printed).not.toMatch(/bimat|0\.7391|instructions|JSON|kkk/);
    }, 40_000);

    it('scans, checks alerts and tests a hidden program, and never logs source, ir, params or symbols', async () => {
        const child = start(KEY, {
            FORMULA_RUNNER_WORKERS: '1',
            FORMULA_RUNNER_SCAN_PROCESSES: '1',
        });
        let printed = '';
        child.stdout.on('data', (chunk) => (printed += chunk));
        child.stderr.on('data', (chunk) => (printed += chunk));
        const [line] = await once(createInterface({ input: child.stdout }), 'line');
        const base = `http://${JSON.parse(line).listening}`;

        const source = `indicator("H")
input bimat_len = int(5, min = 1, max = 50)
bimat_8e02 = ema(close, bimat_len) * 0.7391
filter(close > bimat_8e02)
column("Close", close)
buy(close > bimat_8e02)`;
        const programs = [stored(5, source, { sealed: true })];
        const root = { programId: 5 };
        const params = { bimat_len: 17 };
        const ask = (path: string, body: Uint8Array | string) =>
            vi.waitFor(
                async () => {
                    const reply = await post(base, body as BodyInit, KEY, path);
                    expect(reply.status).toBe(200);
                    return reply.json();
                },
                { timeout: 20_000 },
            );
        const head = { root, programs, params, timeframe: '1D', within: 1 };
        const symbols = { BIMATSYM: CHART_BARS };
        const sealedCalls = [{ id: 5, args: '[["bimat_len",17]]' }];
        expect(await ask('/scan', new Uint8Array(frame(head, symbols)))).toMatchObject({
            ok: true,
            columns: [{ name: 'Close' }],
            rows: [{ symbol: 'BIMATSYM', date: '2025-09-22' }],
            sealedCalls,
        });
        const alert = {
            id: 3,
            symbol: 0,
            condition: null,
            level: null,
            geometry: null,
            root,
            params,
            plotId: null,
            after: '2025-09-19',
            armed: '2025-09-19',
        };
        const checked = await ask(
            '/alerts',
            new Uint8Array(frame({ ...head, alerts: [alert] }, symbols)),
        );
        expect(checked).toMatchObject({ results: [{ id: 3, problem: null }] });
        const rules = { capital: 100_000, size: 1, fee: 0.0015, tax: 0.001, slippage: 0.001 };
        const test = { rules, from: '2024-01-02', grid: null };
        expect(await ask('/run', JSON.stringify(bodyOf({ ...head, test })))).toMatchObject({
            ok: true,
            result: { kind: 'test', report: { trades: 0 } },
            sealedCalls,
        });
        const broken = await post(base, 'BIMATSYM bimat', KEY, '/scan');
        expect(broken.status).toBe(400);

        await vi.waitFor(() => expect(printed).toContain('"status":400'));
        expect(printed).not.toMatch(/bimat|0\.7391|instructions|FPT|kkk/i);
    }, 60_000);

    it('its worker is stopped mid-compile and replaced, twice', async () => {
        // 64 kB lệnh vẽ mất hàng chục mili giây để biên dịch, nên 1 ms luôn hết giờ trước.
        const slow = `indicator("A")\n${'plot(close)\n'.repeat(5_000)}`;
        const { run } = pool(1, 1, pathToFileURL(join(dir, 'worker.js')));
        expect(await run(slow)).toEqual(TOO_COMPLEX);
        expect(await run(slow)).toEqual(TOO_COMPLEX);
        expect(lines).toEqual(Array(2).fill('{"worker":"TIMEOUT"}'));
    }, 30_000);

    it('its worker crashes on its own and is replaced', async () => {
        const { run } = pool(1, 30_000, pathToFileURL(join(dir, 'worker.js')));
        // Không công thức nào làm bộ biên dịch ném lỗi; HTTP cũng không cho `null` đi qua.
        expect(await run(null as never)).toEqual(TOO_COMPLEX);
        expect(lines).toEqual(['{"worker":"ERR_INVALID_ARG_TYPE"}']);
        expect(await run('indicator("A")\nplot(close)')).toMatchObject({ ok: true });
    }, 30_000);
});
