import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPool, type MemberEvents } from '../src/pool';

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/** Thành viên giả: test tự gọi `ready`, `reply`, `exit` thay chúng. */
function pool(size: number) {
    const members: MemberEvents<string>[] = [];
    const made = createPool<string, string>({
        label: 'fake',
        size,
        timeoutMs: 5_000,
        queue: 4,
        waitMs: 1_500,
        start(events) {
            members.push(events);
            return { post: () => {}, stop: () => Promise.resolve() };
        },
    });
    const run = (job: string) => made.run(job).catch((error: Error) => error.message);
    return { members, run };
}

describe('a member that fails to start', () => {
    it('leaves the queue alone while another is working or starting', async () => {
        const { members, run } = pool(2);
        const [first, second] = members;
        const waiting = run('a');
        second!.exit();
        first!.ready();
        first!.reply('done a', false);
        expect(await waiting).toBe('done a');

        // Cái thay thế lại hỏng trong lúc cái còn lại đang bận.
        const running = run('b');
        const next = run('c');
        await vi.advanceTimersByTimeAsync(1_000);
        expect(members).toHaveLength(3);
        members[2]!.exit();
        first!.reply('done b', false);
        first!.reply('done c', false);
        expect(await Promise.all([running, next])).toEqual(['done b', 'done c']);
    });

    it('refuses the queue once none is left', async () => {
        const { members, run } = pool(2);
        const waiting = run('a');
        members[0]!.exit();
        members[1]!.exit();
        expect(await waiting).toBe('BUSY');
    });
});

it('nothing holds a job once it has started or left the queue', async () => {
    const { members, run } = pool(1);
    members[0]!.ready();
    const done = run('a');
    // Chỉ còn đồng hồ của việc đang chạy: đồng hồ chờ giữ cả thân yêu cầu.
    expect(vi.getTimerCount()).toBe(1);
    const refused = run('b');
    expect(vi.getTimerCount()).toBe(2);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(await refused).toBe('BUSY');
    members[0]!.reply('done', false);
    expect(await done).toBe('done');
    expect(vi.getTimerCount()).toBe(0);
});
