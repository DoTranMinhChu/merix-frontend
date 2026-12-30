import type { Rules } from '@merix/analysis';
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
    /** Khoá những gói worker nói là còn giữ. */
    held: string[] = [];
    postMessage(message: ToWorker) {
        this.got.push(structuredClone(message));
        const { request } = message;
        if ('bundle' in request) this.held = [...new Set([...this.held, request.bundle.key])];
    }
    terminate() {
        this.alive = false;
    }
    ready() {
        this.onmessage?.({ data: 'ready' });
    }
    reply(reply: EngineReply = DONE) {
        this.onmessage?.({ data: { id: this.got.at(-1)!.id, reply, held: this.held } });
    }
    /** Khoá của những việc đã nhận, theo thứ tự. */
    get order(): string[] {
        return this.got.map(({ request }) =>
            'bundle' in request ? request.bundle.key : request.kind,
        );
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
        workers[0]!.onmessage?.({ data: { id: workers[1]!.got[0]!.id, reply: DONE, held: [] } });
        workers[0]!.onerror?.();
        expect(await settled(next)).toBe('pending');
        expect(workers[1]!.alive).toBe(true);
    });

    it('sends a bundle whole only when the worker no longer holds it', async () => {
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
        workers[0]!.held = [];
        await send('b');
        expect(await send('a')).toBe('// a');
    });

    it('sends the bars of a strategy test once, and again to a new worker', async () => {
        const h = host();
        const rows = [{ time: 1, open: 1, high: 1, low: 1, close: 1, isClosed: true }];
        const test = (key: string): EngineRequest => ({
            kind: 'test',
            bundle: bundle(key),
            params: {},
            bars: { key: 'rows', rows },
            rules: {} as Rules,
            timeframe: '1D',
            ranges: [[0, 0]],
            trades: false,
        });
        const sent = () =>
            (workers.at(-1)!.last as Extract<EngineRequest, { kind: 'test' }>).bars.rows;
        void h.call(test('a'));
        workers[0]!.ready();
        expect(sent()).toHaveLength(1);
        workers[0]!.held = ['a', 'rows'];
        workers[0]!.reply();
        void h.call(test('b'));
        expect(sent()).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(2_500);
        void h.call(test('a'));
        workers[1]!.ready();
        expect(sent()).toHaveLength(1);
    });

    it('forget sends the whole bundle again, even if a reply was on its way', async () => {
        const h = host();
        void h.call(job('a'));
        workers[0]!.ready();
        workers[0]!.reply();
        void h.call(job('b'));
        h.forget('a');
        // Câu trả lời này vẫn nói worker còn giữ `a`: đó là bản cũ, có thể là bản hỏng.
        workers[0]!.reply();
        void h.call(job('a'));
        expect(workers[0]!.last).toMatchObject({ bundle: { key: 'a', source: '// a' } });
        workers[0]!.reply();
        void h.call(job('a'));
        expect(workers[0]!.last).toMatchObject({ bundle: { key: 'a', source: '' } });
    });

    describe('slots', () => {
        const SUPERSEDED = { ok: false, reason: 'superseded', diagnostics: [] };
        const withRev = (key: string, rev: number) =>
            ({ ...job(key), params: { rev } }) as EngineRequest;

        it('a newer run replaces the one waiting in its slot, and only that one', async () => {
            const h = host();
            const running = h.call(withRev('a', 1), 's1');
            workers[0]!.ready();
            const waiting = h.call(withRev('a', 2), 's1');
            const other = h.call(withRev('a', 3), 's2');
            const loose = [h.call(withRev('a', 4)), h.call(withRev('a', 5))];
            const newest = h.call(withRev('a', 6), 's1');
            expect(await settled(waiting)).toEqual(SUPERSEDED);
            for (const each of [running, other, ...loose, newest])
                expect(await settled(each)).toBe('pending');
            expect(workers[0]!.alive).toBe(true);
            for (let i = 0; i < 5; i += 1) workers[0]!.reply();
            // Việc đang chạy vẫn chạy xong; bản mới giữ chỗ của bản cũ trong hàng.
            const revs = workers[0]!.got.map(
                ({ request }) => (request as unknown as { params: { rev: number } }).params.rev,
            );
            expect(revs).toEqual([1, 6, 3, 4, 5]);
            for (const each of [running, other, ...loose, newest]) expect(await each).toBe(DONE);
        });

        it('replaces while the worker is still loading', async () => {
            const h = host();
            const old = h.call(withRev('a', 1), 's');
            const newest = h.call(withRev('a', 2), 's');
            expect(await settled(old)).toEqual(SUPERSEDED);
            workers[0]!.ready();
            expect(workers[0]!.got).toHaveLength(1);
            workers[0]!.reply();
            expect(await newest).toBe(DONE);
        });

        it('a newer run that fails at once still replaces the waiting one', async () => {
            const h = host();
            const hung = h.call(job('bad'));
            workers[0]!.ready();
            vi.advanceTimersByTime(2_500);
            await hung;
            void h.call(job('busy'));
            const waiting = h.call(job('a'), 's');
            expect(await settled(h.call(job('bad'), 's'))).toMatchObject({ reason: 'timeout' });
            expect(await settled(waiting)).toEqual(SUPERSEDED);
            workers[1]!.ready();
            workers[1]!.reply();
            expect(workers[1]!.order).toEqual(['busy']);
        });
    });

    describe('turns', () => {
        it('a slow program asked for again and again waits for the others', () => {
            const h = host();
            const slots = ['s1', 's2', 's3'];
            const askSlow = () => {
                for (const slot of slots) void h.call(job('slow'), slot);
            };
            askSlow();
            workers[0]!.ready();
            void h.call(job('light'), 'l');
            for (let i = 0; i < 6; i += 1) {
                askSlow();
                workers[0]!.reply();
                if (workers[0]!.order.at(-1) === 'light') {
                    workers[0]!.reply();
                    void h.call(job('light'), 'l');
                }
            }
            // Không bao giờ hai lượt `slow` liền nhau khi `light` đang chờ.
            expect(workers[0]!.order.slice(0, 7).join(' ')).toBe(
                'slow light slow light slow light slow',
            );
        });

        it('a program that changes on every request cannot push in front', () => {
            const h = host();
            let edit = 0;
            const type = () => void h.call(job(`draft${++edit}`), 'preview');
            void h.call(job('light'), 'l');
            workers[0]!.ready();
            type();
            void h.call(job('light'), 'l');
            for (let i = 0; i < 4; i += 1) {
                type();
                workers[0]!.reply();
                type();
                if (workers[0]!.order.at(-1) === 'light') void h.call(job('light'), 'l');
            }
            const kinds = workers[0]!.order.map((key) => key.replace(/\d+/, ''));
            expect(kinds).toEqual(['light', 'draft', 'light', 'draft', 'light']);
        });

        it('a program that changes on every request is not left waiting either', () => {
            const h = host();
            void h.call(job('a'), 'a');
            workers[0]!.ready();
            void h.call(job('b'), 'b');
            let edit = 0;
            for (let i = 0; i < 6; i += 1) {
                for (const key of ['a', 'b']) void h.call(job(key), key);
                void h.call(job(`draft${++edit}`), 'preview');
                workers[0]!.reply();
            }
            const kinds = workers[0]!.order.map((key) => key.replace(/\d+/, ''));
            expect(kinds).toEqual(['a', 'b', 'draft', 'a', 'b', 'draft', 'a']);
        });

        it('debug requests keep their order', () => {
            const h = host();
            void h.call(job('a'));
            workers[0]!.ready();
            void h.call({ ...job('a'), kind: 'debugStart' } as EngineRequest);
            void h.call({ kind: 'debugStep', to: 'next', barIndex: 0 });
            void h.call({ kind: 'debugStop' });
            void h.call({ ...job('b'), kind: 'debugStart' } as EngineRequest);
            for (let i = 0; i < 4; i += 1) workers[0]!.reply();
            expect(workers[0]!.got.map(({ request }) => request.kind)).toEqual([
                'run',
                'debugStart',
                'debugStep',
                'debugStop',
                'debugStart',
            ]);
        });
    });

    it('a stopped debug session is not blamed for what comes after it', async () => {
        const h = host();
        void h.call({ ...job('d'), kind: 'debugStart' } as EngineRequest);
        workers[0]!.ready();
        workers[0]!.reply();
        const stop = h.call({ kind: 'debugStop' });
        workers[0]!.reply();
        expect(await stop).toBe(DONE);
        const step = h.call({ kind: 'debugStep', to: 'end', barIndex: 0 });
        vi.advanceTimersByTime(2_500);
        expect(await step).toMatchObject({ reason: 'timeout' });
        expect(await settled(h.call(job('d')))).toBe('pending');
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
        const queued = h.call(job('b'), 's');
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
