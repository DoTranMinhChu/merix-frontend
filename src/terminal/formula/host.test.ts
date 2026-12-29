import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineReply, EngineRequest } from './engine';
import { createFormulaHost, type FromWorker, type ToWorker } from './host';
import type { ProgramBundle } from './protocol';

class FakeWorker {
    onmessage: ((event: { data: FromWorker }) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    readonly got: ToWorker[] = [];
    alive = true;
    postMessage(message: ToWorker) {
        this.got.push(structuredClone(message));
    }
    terminate() {
        this.alive = false;
    }
    ready() {
        this.onmessage?.({ data: 'ready' });
    }
    reply(reply: EngineReply = DONE) {
        this.onmessage?.({ data: { id: this.got.at(-1)!.id, reply } });
    }
    get last(): EngineRequest | undefined {
        return this.got.at(-1)?.request;
    }
}

const DONE = { ok: true, output: {}, elapsedMs: 1 } as unknown as EngineReply;
const bars = {
    time: new Float64Array(1),
    open: new Float64Array(1),
    high: new Float64Array(1),
    low: new Float64Array(1),
    close: new Float64Array(1),
    volume: new Float64Array(1),
};
const bundle = (key: string): ProgramBundle => ({
    key,
    source: `// ${key}`,
    imports: [],
    library: [],
});
const job = (key: string): EngineRequest => ({
    kind: 'run',
    bundle: bundle(key),
    params: {},
    bars,
});

let workers: FakeWorker[];
const host = () =>
    createFormulaHost(() => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker as unknown as Worker;
    });
/** Kết quả nếu lời hứa đã xong, không thì `'pending'`. */
const settled = (promise: Promise<EngineReply>) => Promise.race([promise, 'pending' as const]);

beforeEach(() => {
    workers = [];
    vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('createFormulaHost', () => {
    it('starts no worker until there is work, then runs one job at a time in order', async () => {
        const h = host();
        expect(workers).toHaveLength(0);
        const first = h.call(job('a'));
        const second = h.call(job('b'));
        expect(workers).toHaveLength(1);
        expect(workers[0]!.got).toHaveLength(0);
        workers[0]!.ready();
        expect(workers[0]!.got).toHaveLength(1);
        workers[0]!.reply();
        expect(await first).toBe(DONE);
        expect(workers[0]!.got).toHaveLength(2);
        workers[0]!.reply();
        expect(await second).toBe(DONE);
        expect(workers).toHaveLength(1);
    });

    it('a hung program is killed and the next one still runs', async () => {
        const h = host();
        const hung = h.call(job('hung'));
        const next = h.call(job('next'));
        workers[0]!.ready();
        vi.advanceTimersByTime(2_499);
        expect(workers[0]!.alive).toBe(true);
        vi.advanceTimersByTime(1);
        expect(workers[0]!.alive).toBe(false);
        expect(await hung).toEqual({ ok: false, reason: 'timeout', diagnostics: [] });

        workers[1]!.ready();
        expect(workers[1]!.last).toMatchObject({ bundle: { key: 'next' } });
        workers[1]!.reply();
        expect(await next).toBe(DONE);
    });

    it('the killed program fails at once until forgotten', async () => {
        const h = host();
        const hung = h.call(job('hung'));
        const queued = h.call(job('hung'));
        workers[0]!.ready();
        vi.advanceTimersByTime(2_500);
        await hung;
        expect(await settled(queued)).toMatchObject({ reason: 'timeout' });
        expect(await settled(h.call(job('hung')))).toMatchObject({ reason: 'timeout' });
        expect(workers).toHaveLength(1);

        // Cả khi worker đang bận việc khác.
        void h.call(job('busy'));
        expect(await settled(h.call(job('hung')))).toMatchObject({ reason: 'timeout' });

        h.forget('hung');
        const again = h.call(job('hung'));
        workers[1]!.ready();
        workers[1]!.reply();
        workers[1]!.reply();
        expect(await again).toBe(DONE);
    });

    it('worker load time does not count as run time', async () => {
        const h = host();
        const slow = h.call(job('a'));
        vi.advanceTimersByTime(9_000);
        workers[0]!.ready();
        vi.advanceTimersByTime(2_400);
        workers[0]!.reply();
        expect(await slow).toBe(DONE);
        // Đồng hồ cũ không giết worker đang rảnh.
        vi.advanceTimersByTime(60_000);
        expect(workers[0]!.alive).toBe(true);
    });

    it.each([
        ['never loads', () => vi.advanceTimersByTime(10_000)],
        ['fails to load', () => workers[0]!.onerror?.()],
    ])('a worker that %s fails the queue without blaming a program', async (_name, fail) => {
        const h = host();
        const jobs = [h.call(job('a')), h.call(job('b'))];
        fail();
        for (const each of jobs) expect(await settled(each)).toMatchObject({ reason: 'crashed' });
        expect(workers[0]!.alive).toBe(false);
        expect(workers).toHaveLength(1);

        const again = h.call(job('a'));
        workers[1]!.ready();
        workers[1]!.reply();
        expect(await again).toBe(DONE);
    });

    it('a browser that refuses the worker is a failure, not an exception', async () => {
        const h = createFormulaHost(() => {
            throw new Error('SecurityError');
        });
        expect(await h.call(job('a'))).toMatchObject({ ok: false, reason: 'crashed' });
    });

    it.each([
        ['dies', (w: FakeWorker) => w.onerror?.()],
        ['sends something unreadable', (w: FakeWorker) => w.onmessageerror?.()],
        [
            'runs out of memory inside the engine',
            (w: FakeWorker) => w.reply({ ok: false, reason: 'crashed', diagnostics: [] }),
        ],
    ])('a worker that %s is replaced and the program remembered', async (_name, die) => {
        const h = host();
        const bomb = h.call(job('bomb'));
        const next = h.call(job('next'));
        workers[0]!.ready();
        die(workers[0]!);
        expect(await bomb).toMatchObject({ reason: 'crashed' });
        expect(workers[0]!.alive).toBe(false);
        workers[1]!.ready();
        workers[1]!.reply();
        expect(await next).toBe(DONE);
        expect(await settled(h.call(job('bomb')))).toMatchObject({ reason: 'crashed' });
    });

    it('a worker that dies while idle is replaced by the next job', async () => {
        const h = host();
        const first = h.call(job('a'));
        workers[0]!.ready();
        workers[0]!.reply();
        await first;
        workers[0]!.onerror?.();
        const again = h.call(job('a'));
        workers[1]!.ready();
        workers[1]!.reply();
        expect(await again).toBe(DONE);
    });

    it('ignores a reply that comes from a killed worker', async () => {
        const h = host();
        void h.call(job('hung'));
        const next = h.call(job('next'));
        workers[0]!.ready();
        vi.advanceTimersByTime(2_500);
        workers[1]!.ready();
        workers[0]!.onmessage?.({ data: { id: workers[1]!.got[0]!.id, reply: DONE } });
        workers[0]!.onerror?.();
        expect(await settled(next)).toBe('pending');
        expect(workers[1]!.alive).toBe(true);
    });

    it('sends each bundle once per worker, and again after it was pushed out', async () => {
        const h = host();
        const send = async (key: string) => {
            const reply = h.call(job(key));
            if (workers[0]!.got.length === 0) workers[0]!.ready();
            workers[0]!.reply();
            await reply;
            return (workers[0]!.last as { bundle: ProgramBundle }).bundle.source;
        };
        expect(await send('a')).toBe('// a');
        expect(await send('a')).toBe('');
        for (let i = 0; i < 24; i += 1) await send(`k${i}`);
        expect(await send('a')).toBe('// a');
    });

    it('params that cannot be copied fail that call only', async () => {
        const h = host();
        const broken = h.call({
            ...job('a'),
            params: { x: () => 1 },
        } as unknown as EngineRequest);
        workers[0]!.ready();
        expect(await broken).toMatchObject({ reason: 'crashed' });
        const next = h.call(job('a'));
        // Gói chưa tới worker lần nào, nên phải gửi đủ.
        expect(workers[0]!.last).toMatchObject({ bundle: { source: '// a' } });
        workers[0]!.reply();
        expect(await next).toBe(DONE);
    });

    it('a debug step that hangs blames the program being debugged', async () => {
        const h = host();
        const start = h.call({ ...job('d'), kind: 'debugStart' } as EngineRequest);
        workers[0]!.ready();
        workers[0]!.reply();
        await start;
        const step = h.call({ kind: 'debugStep', to: 'end', barIndex: 0 });
        vi.advanceTimersByTime(2_500);
        expect(await step).toMatchObject({ reason: 'timeout' });
        expect(await settled(h.call(job('d')))).toMatchObject({ reason: 'timeout' });
    });

    it('dispose rejects nothing and stops the worker', async () => {
        const h = host();
        const running = h.call(job('a'));
        const queued = h.call(job('b'));
        workers[0]!.ready();
        h.dispose();
        expect(workers[0]!.alive).toBe(false);
        expect(await settled(running)).toMatchObject({ ok: false });
        expect(await settled(queued)).toMatchObject({ ok: false });
        expect(await settled(h.call(job('c')))).toMatchObject({ ok: false });
        expect(workers).toHaveLength(1);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('dispose while the worker is loading leaves nothing waiting', async () => {
        const h = host();
        const waiting = h.call(job('a'));
        h.dispose();
        workers[0]!.ready();
        expect(await settled(waiting)).toMatchObject({ ok: false });
        expect(vi.getTimerCount()).toBe(0);
    });
});
