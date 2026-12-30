// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibResult } from '../../library/client';
import type { ScanRequest, ScanStatus } from '../../tools/types';
import { getMarket } from '../data/merixBars';
import { createScanRun, lastBarOpen, loadBoard, type ScanState } from './scan';

vi.mock('../data/merixBars', async (original) => ({
    ...(await original<object>()),
    getMarket: vi.fn(),
}));

const REQUEST: ScanRequest = {
    target: { source: 'filter(close > 10)' },
    params: {},
    timeframe: '1D',
    within: 1,
};
const status = (patch: Partial<ScanStatus> = {}): ScanStatus => ({
    scanId: 'a',
    state: 'RUNNING',
    ahead: 0,
    done: 0,
    total: 100,
    reason: null,
    session: '2026-12-29',
    current: 100,
    columns: [],
    rows: [],
    skipped: { quiet: 0, adjusting: 0 },
    failed: 0,
    ...patch,
});
type Reply = LibResult<ScanStatus>;
const ok = (patch?: Partial<ScanStatus>): Reply => ({ ok: true, data: status(patch) });
const no = (code: string, http = 400): Reply => ({ ok: false, status: http, code });

function setup() {
    const client = {
        startScan: vi.fn(async (_req: ScanRequest): Promise<Reply> => ok()),
        scan: vi.fn(async (_id: string): Promise<Reply> => ok()),
        cancelScan: vi.fn(),
    };
    const states: ScanState[] = [];
    const run = createScanRun(client, (state) => states.push(state));
    return { client, run, states, last: () => states.at(-1) };
}
const second = (n = 1) => vi.advanceTimersByTimeAsync(n * 1000);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('the price board is asked for in batches, and one that fails fails the whole', async () => {
    const market = vi.mocked(getMarket);
    const asked = (params: URLSearchParams) => params.get('symbols')!.split(',');
    market.mockImplementation(async (params) => ({
        items: asked(params as URLSearchParams).map((symbol) => ({ symbol })),
    }));
    const symbols = Array.from({ length: 200 }, (_, i) => `S${i}`);
    expect([...(await loadBoard(symbols)).keys()].sort()).toEqual([...symbols].sort());
    expect(market.mock.calls.map(([params]) => asked(params as URLSearchParams).length)).toEqual([
        90, 90, 20,
    ]);
    market.mockRejectedValueOnce(new Error('offline'));
    await expect(loadBoard(symbols)).rejects.toThrow('offline');
});

describe('scan run', () => {
    it('polls until done and stops', async () => {
        const { client, run, last } = setup();
        run.start(REQUEST);
        expect(last()).toEqual({ phase: 'busy', status: null });
        await second(0);
        expect(client.startScan).toHaveBeenCalledWith(REQUEST);
        client.scan.mockResolvedValueOnce(ok({ done: 40 }));
        await second();
        expect(last()).toMatchObject({ phase: 'busy', status: { done: 40 } });
        client.scan.mockResolvedValueOnce(ok({ state: 'DONE', done: 100 }));
        await second();
        expect(last()).toMatchObject({ phase: 'done', status: { done: 100 } });
        await second(10);
        expect(client.scan).toHaveBeenCalledTimes(2);
        // Đã xong thì không còn gì để huỷ.
        run.dispose();
        expect(client.cancelScan).not.toHaveBeenCalled();
    });

    it('a cached result needs no question', async () => {
        const { client, run, last } = setup();
        client.startScan.mockResolvedValueOnce(ok({ state: 'DONE' }));
        run.start(REQUEST);
        await second(5);
        expect(last()?.phase).toBe('done');
        expect(client.scan).not.toHaveBeenCalled();
    });

    it('closing cancels, switching tabs does not', async () => {
        const { client, run, states } = setup();
        run.start(REQUEST);
        await second(0);
        // Sang thẻ khác thì bảng chỉ bị ẩn: không ai gọi gì, và lượt quét vẫn được hỏi.
        await second(3);
        expect(client.scan).toHaveBeenCalledTimes(3);
        expect(client.cancelScan).not.toHaveBeenCalled();
        run.dispose();
        expect(client.cancelScan).toHaveBeenCalledExactlyOnceWith('a');
        const seen = states.length;
        await second(5);
        expect(client.scan).toHaveBeenCalledTimes(3);
        expect(states).toHaveLength(seen);
    });

    it('stopping before the server has answered still cancels', async () => {
        const { client, run, last } = setup();
        run.start(REQUEST);
        run.cancel();
        expect(last()).toEqual({ phase: 'idle' });
        await second(5);
        expect(client.cancelScan).toHaveBeenCalledExactlyOnceWith('a');
        expect(last()).toEqual({ phase: 'idle' });
    });

    it('a late answer of an old scan is dropped', async () => {
        const { client, run, last } = setup();
        let late!: (reply: Reply) => void;
        client.scan.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
        run.start(REQUEST);
        await second();
        client.startScan.mockResolvedValueOnce(ok({ scanId: 'b' }));
        run.start({ ...REQUEST, within: 5 });
        expect(client.cancelScan).toHaveBeenCalledExactlyOnceWith('a');
        await second(0);
        late(ok({ state: 'DONE' }));
        await second(0);
        expect(last()).toMatchObject({ phase: 'busy', status: { scanId: 'b' } });
    });

    it('a new scan waits for the server to let go of the one it replaces', async () => {
        const { client, run, last } = setup();
        run.start(REQUEST);
        await second(0);
        client.startScan.mockResolvedValueOnce(no('SCAN_BUSY', 409));
        run.start(REQUEST);
        await second(0);
        expect(last()?.phase).toBe('busy');
        await second();
        expect(client.startScan).toHaveBeenCalledTimes(3);
        expect(last()).toMatchObject({ phase: 'busy', status: { scanId: 'a' } });
    });

    it('a scan of another tab is reported at once', async () => {
        const { client, run, last } = setup();
        client.startScan.mockResolvedValue(no('SCAN_BUSY', 409));
        run.start(REQUEST);
        await second(5);
        expect(client.startScan).toHaveBeenCalledTimes(1);
        expect(last()).toMatchObject({ phase: 'failed', code: 'SCAN_BUSY' });
    });

    it('a restarted server offers to scan again', async () => {
        const { client, run, last } = setup();
        run.start(REQUEST);
        client.scan.mockResolvedValue(no('NOT_FOUND', 404));
        await second();
        expect(last()).toMatchObject({ phase: 'failed', code: 'LOST' });
        await second(5);
        expect(client.scan).toHaveBeenCalledTimes(1);
    });

    it('a short outage is asked again three times, then reported', async () => {
        const { client, run, last } = setup();
        run.start(REQUEST);
        client.scan.mockResolvedValueOnce(no('NETWORK', 0));
        client.scan.mockResolvedValueOnce(no('UNAVAILABLE', 503));
        await second(3);
        expect(last()?.phase).toBe('busy');
        client.scan.mockResolvedValue(no('NETWORK', 0));
        await second(3);
        expect(last()?.phase).toBe('busy');
        await second();
        expect(last()).toMatchObject({ phase: 'failed', code: 'NETWORK' });
        await second(10);
        expect(client.scan).toHaveBeenCalledTimes(7);
        // Máy chủ có thể vẫn đang chạy nó: lần sau phải huỷ trước.
        run.start(REQUEST);
        expect(client.cancelScan).toHaveBeenCalledExactlyOnceWith('a');
    });

    it('a failed scan says why, a refusal keeps its wait', async () => {
        const { client, run, last } = setup();
        client.startScan.mockResolvedValueOnce(ok({ state: 'FAILED', reason: 'HEAVY' }));
        run.start(REQUEST);
        await second(0);
        expect(last()).toEqual({ phase: 'failed', code: 'HEAVY' });
        client.startScan.mockResolvedValueOnce({
            ok: false,
            status: 429,
            code: 'RATE_LIMITED',
            retryAfter: 90,
        });
        run.start(REQUEST);
        await second(0);
        expect(last()).toMatchObject({ phase: 'failed', code: 'RATE_LIMITED', retryAfter: 90 });
    });
});

describe('the last bar', () => {
    const at = (day: string) => Date.parse(`${day}T20:00:00+07:00`);
    it('a week or a month is open until its last weekday', () => {
        // 29/12/2026 là thứ Ba.
        expect(lastBarOpen('2026-12-29', '1W', at('2026-12-29'))).toBe(true);
        expect(lastBarOpen('2026-12-29', '1M', at('2026-12-29'))).toBe(true);
        expect(lastBarOpen('2026-12-31', '1M', at('2026-12-31'))).toBe(false);
        expect(lastBarOpen('2026-12-25', '1W', at('2026-12-26'))).toBe(false);
        expect(lastBarOpen('2026-12-29', '1D', at('2026-12-29'))).toBe(false);
    });
    it('a week that ends with a holiday is over once the next one has begun', () => {
        expect(lastBarOpen('2026-12-31', '1W', at('2026-12-31'))).toBe(true);
        expect(lastBarOpen('2026-12-31', '1W', at('2027-01-04'))).toBe(false);
    });
});
