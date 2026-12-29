import { fork } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChildren, type ChildOptions, type ChildPool } from '../src/children';
import { BusyError, LostError } from '../src/pool';

const cleanups: (() => unknown)[] = [];
let lines: string[] = [];

beforeEach(() => {
    lines = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => void lines.push(line));
});
afterEach(async () => {
    for (const clean of cleanups.splice(0).reverse()) await clean();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
});

/** Tiến trình thật, một cái, trần nhỏ: máy chạy test không có nhiều bộ nhớ. */
function children(over: Partial<ChildOptions> = {}): ChildPool {
    const made = createChildren({
        entry: new URL('./fixtures/child.mjs', import.meta.url),
        size: 1,
        timeoutMs: 20_000,
        queue: 4,
        waitMs: 30_000,
        heapMb: 64,
        rssMb: 260,
        ...over,
    });
    cleanups.push(() => made.close());
    return made;
}
interface Echo {
    payload: unknown;
    pid: number;
    env: Record<string, string>;
    argv: string[];
}
const echo = async (pool: ChildPool, payload?: unknown) =>
    (await pool.run('echo', payload)) as Echo;
const alive = (pid: number) => {
    try {
        return process.kill(pid, 0);
    } catch {
        return false;
    }
};

describe('children', { timeout: 40_000 }, () => {
    it('take a job by name and carry bytes both ways', async () => {
        const pool = children();
        const bytes = Buffer.from([0, 255, 7]);
        expect((await echo(pool, bytes)).payload).toEqual(bytes);
        expect((await echo(pool, { a: Float64Array.of(1, Number.NaN) })).payload).toEqual({
            a: Float64Array.of(1, Number.NaN),
        });
    });

    it('do not see the key, nor anything else the service was started with', async () => {
        vi.stubEnv('FORMULA_RUNNER_KEY', 'bi_mat'.repeat(6));
        vi.stubEnv('MERIX_ANYTHING', 'bi_mat');
        vi.stubEnv('NODE_OPTIONS', '--no-warnings');
        const { env, argv } = await echo(children());
        expect(JSON.stringify(env)).not.toContain('bi_mat');
        expect(Object.keys(env).filter((name) => /merix|runner|NODE_OPTIONS/i.test(name))).toEqual(
            [],
        );
        expect(argv).toEqual([
            '--max-old-space-size=64',
            '--disallow-code-generation-from-strings',
        ]);
    });

    it('cannot make code from strings', async () => {
        await expect(children().run('eval', null)).rejects.toThrow(LostError);
    });

    it('a crash costs its own job only, and says nothing', async () => {
        const pool = children();
        await expect(pool.run('crash', null)).rejects.toThrow(LostError);
        expect(lines).toEqual(['{"child":1}']);
        expect((await echo(pool, 'after')).payload).toBe('after');
    });

    it('a hung child is killed and the next job runs', async () => {
        const pool = children({ timeoutMs: 1_000 });
        const { pid } = await echo(pool);
        const hung = expect(pool.run('hang', null)).rejects.toThrow(LostError);
        expect((await echo(pool, 'after')).payload).toBe('after');
        await hung;
        expect(alive(pid)).toBe(false);
        expect(lines).toEqual(['{"child":"TIMEOUT"}']);
    });

    it('a job that exhausts the heap does not stop the service', async () => {
        const pool = children({ rssMb: 2_000 });
        await expect(pool.run('array', null)).rejects.toThrow(LostError);
        expect(lines).toHaveLength(1);
        expect(lines[0]).not.toContain('TIMEOUT');
        expect((await echo(pool, 'after')).payload).toBe('after');
    });

    it('a job that grows outside the heap is killed at the memory limit', async () => {
        const pool = children();
        await expect(pool.run('outside', null)).rejects.toThrow(LostError);
        expect(lines).toEqual(['{"child":"MEMORY"}']);
        expect((await echo(pool, 'after')).payload).toBe('after');
    });

    it('serve many jobs, and are replaced once a job leaves them large', async () => {
        const pool = children({ rssMb: 400 });
        const { pid } = await echo(pool);
        for (let i = 0; i < 20; i += 1) expect((await echo(pool)).pid).toBe(pid);
        // Quá nửa trần: việc sau sẽ bị giết oan vì thứ việc trước để lại.
        expect(await pool.run('leave', 200)).toBe(pid);
        expect((await echo(pool)).pid).not.toBe(pid);
        expect(alive(pid)).toBe(false);
        expect(lines).toEqual([]);
    });

    it('a caller that leaves stops its running job and frees the slot', async () => {
        const pool = children();
        const { pid } = await echo(pool);
        const caller = new AbortController();
        const running = expect(pool.run('hang', null, caller.signal)).rejects.toThrow();
        caller.abort();
        await running;
        expect((await echo(pool, 'after')).payload).toBe('after');
        expect(alive(pid)).toBe(false);
        expect(lines).toEqual(['{"child":"CANCELLED"}']);
    });

    it('a caller that leaves after its answer stops nothing', async () => {
        const pool = children();
        const caller = new AbortController();
        const { pid } = (await pool.run('echo', null, caller.signal)) as Echo;
        const next = echo(pool);
        caller.abort();
        expect((await next).pid).toBe(pid);
        expect(lines).toEqual([]);
    });

    it('a full queue answers busy, and so does a job that waited too long', async () => {
        const pool = children({ queue: 1, waitMs: 300 });
        await vi.waitFor(() => echo(pool), { timeout: 20_000 });
        const running = pool.run('hang', null).catch((error: Error) => error);
        const waiting = pool.run('echo', null);
        await expect(pool.run('echo', null)).rejects.toThrow(BusyError);
        await expect(waiting).rejects.toThrow(BusyError);
        await pool.close();
        expect(await running).toBeInstanceOf(LostError);
    });

    it('a child that never starts is BUSY, not the job being heavy', async () => {
        const pool = children({ entry: new URL('./fixtures/missing.mjs', import.meta.url) });
        await expect(pool.run('echo', null)).rejects.toThrow(BusyError);
    });

    it('a child whose service is gone leaves by itself', async () => {
        const entry = new URL('./fixtures/child.mjs', import.meta.url);
        const child = fork(entry, ['1e9'], { serialization: 'advanced' });
        cleanups.push(() => child.kill());
        await once(child, 'message');
        child.disconnect();
        expect(await once(child, 'exit')).toEqual([0, null]);
    });

    it('closing leaves no child behind', async () => {
        const pool = children({ size: 2 });
        const { pid } = await echo(pool);
        const hung = pool.run('hang', null).catch(() => 'lost');
        await pool.close();
        expect(await hung).toBe('lost');
        expect(alive(pid)).toBe(false);
        await expect(pool.run('echo', null)).rejects.toThrow(BusyError);
    });
});
