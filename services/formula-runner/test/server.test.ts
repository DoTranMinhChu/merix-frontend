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
import { createPool, MAX_QUEUE, type Pool } from '../src/pool';
import { createServer } from '../src/server';

const KEY = 'k'.repeat(32);
const TOO_COMPLEX = { ok: false, reason: 'TOO_COMPLEX', diagnostics: [] };
const FIXTURE = new URL('./fixtures/worker.mjs', import.meta.url);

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
function pool(size: number, timeoutMs: number, entry = FIXTURE, waitMs = 30_000): Pool {
    const made = createPool(size, timeoutMs, waitMs, entry);
    cleanups.push(() => made.close());
    return made;
}

async function listen(run: Pool['run']): Promise<string> {
    const server = createServer({ key: KEY, run });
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
        expect((await post(base, '{"source":"x"}', KEY, '/run')).status).toBe(404);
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

    const start = (key?: string) => {
        const { FORMULA_RUNNER_KEY: _, ...env } = process.env;
        const child = spawn(process.execPath, [join(dir, 'main.js')], {
            env: { ...env, FORMULA_RUNNER_PORT: '0', ...(key && { FORMULA_RUNNER_KEY: key }) },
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
