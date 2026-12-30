// @vitest-environment happy-dom
import { cleanup, createEvent, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardItem } from '@core/api/marketBoard';
import { boardItem } from '@modules/workspace/board/fixture';
import { getMarket } from '../../data/merixBars';
import { searchLibrary, type LibResult } from '../../../library/client';
import type { IndicatorCard } from '../../../library/types';
import type { ScanRequest, ScanStatus } from '../../../tools/types';
import type { FailureReason, UserInfo, Workbench } from '../../formula/protocol';
import { scanT, type ScanKey } from '../../i18n/scan';
import { newDraft, saveDraft } from '../../indicators/drafts';
import { failed, fakeUserHost, ready } from '../../indicators/fakeUserHost';
import { setUserHost } from '../../indicators/user';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY } from '../../workspace/storage';
import { ScanPanel, type ScanPanelProps } from './ScanPanel';

const client = vi.hoisted(() => ({ startScan: vi.fn(), scan: vi.fn(), cancelScan: vi.fn() }));
vi.mock('../../../tools/client', () => ({ createToolsClient: () => client }));
vi.mock('../../../library/client', () => ({ searchLibrary: vi.fn() }));
vi.mock('../../data/merixBars', async (original) => ({
    ...(await original<object>()),
    getMarket: vi.fn(),
}));

const t = scanT('vi');
type Reply = LibResult<ScanStatus>;
type Rows = ScanStatus['rows'];

const row = (symbol: string, value: number | null, patch: Partial<Rows[number]> = {}) => ({
    symbol,
    date: '2026-12-29',
    close: 10,
    volume: 1000,
    values: [value],
    ...patch,
});
const column = (name: string, patch: Partial<ScanStatus['columns'][number]> = {}) => ({
    name,
    format: 'number',
    decimals: null,
    align: 'right' as const,
    ...patch,
});
const status = (patch: Partial<ScanStatus> = {}): ScanStatus => ({
    scanId: 'a',
    state: 'DONE',
    ahead: 0,
    done: 1650,
    total: 1650,
    reason: null,
    session: '2026-12-29',
    current: 1650,
    columns: [column('RSI')],
    rows: [row('AAA', 24.79), row('FPT', 28)],
    skipped: { quiet: 0, adjusting: 0 },
    failed: 0,
    ...patch,
});
const ok = (patch?: Partial<ScanStatus>): Reply => ({ ok: true, data: status(patch) });
const no = (code: string, http = 400, more = {}): Reply => ({
    ok: false,
    status: http,
    code,
    ...more,
});

const answer = (seconds = 0) => vi.advanceTimersByTimeAsync(seconds * 1000);
const requests = () => client.startScan.mock.calls.map(([req]) => req as ScanRequest);

function show(patch: Partial<ScanPanelProps> = {}, infos: Record<string, UserInfo> = {}) {
    const { host } = fakeUserHost(infos);
    setUserHost(host);
    const serverTarget = vi.fn<Workbench['serverTarget']>(async () => ({
        target: { source: 'filter(true)' },
        hidden: false,
    }));
    const [list, setList] = createSignal<readonly string[]>([]);
    const [listId, setListId] = createSignal('a');
    const view = render(() => (
        <ScanPanel
            locale="vi"
            target={null}
            signedIn={false}
            loadHost={async () => ({ ...host, serverTarget }) as unknown as Workbench}
            addToWatchlist={(symbols) => setList([...list(), ...symbols].slice(0, 100))}
            removeFromWatchlist={(symbols) =>
                setList(list().filter((symbol) => !symbols.includes(symbol)))
            }
            watchlist={list}
            watchlistId={listId()}
            watchlistName="Danh mục của tôi"
            {...patch}
        />
    ));
    return { ...view, serverTarget, list, setList, setListId };
}
const list = 'Danh mục của tôi';
const button = (key: ScanKey) =>
    screen.getByRole<HTMLButtonElement>('button', { name: t(key, { list }) });
const run = async () => {
    fireEvent.click(button('scan.run'));
    await answer();
};
const pick = (label: ScanKey, value: string) =>
    fireEvent.change(screen.getByLabelText(t(label)), { target: { value } });
const symbols = () =>
    [...document.querySelectorAll('.scan-table tbody th')].map((cell) => cell.textContent);
const cells = (symbol: string) =>
    [...screen.getByText(symbol).closest('tr')!.querySelectorAll('td')].map(
        (cell) => cell.textContent,
    );

/** Chữ của tệp vừa tải xuống. */
async function saved(press: () => void): Promise<string> {
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
        blobs.push(blob as Blob);
        return 'blob:x';
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    press();
    // happy-dom giữ dấu UTF-8 ở đầu, trình duyệt thì bỏ.
    return (await blobs[0]!.text()).replace(/^\uFEFF/u, '');
}

/** Người khác đăng nhập: bảng quên lần mở trước. */
let account = 0;
const nextAccount = () => (document.documentElement.dataset['account'] = String(++account));

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-29T20:00:00+07:00') });
    nextAccount();
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => void data.set(key, value),
        removeItem: (key: string) => void data.delete(key),
        key: (i: number) => [...data.keys()][i] ?? null,
        get length() {
            return data.size;
        },
    });
    client.startScan.mockReset().mockResolvedValue(ok());
    client.scan.mockReset().mockResolvedValue(ok());
    client.cancelScan.mockReset();
    vi.mocked(searchLibrary)
        .mockReset()
        .mockResolvedValue({ ok: true, data: { items: [], nextCursor: null } });
    vi.mocked(getMarket).mockReset().mockResolvedValue({ items: [] });
});
afterEach(() => {
    cleanup();
    setUserHost(null);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('scan panel', () => {
    it('never runs by itself, and a ready-made condition needs no formula', async () => {
        show();
        await answer(5);
        expect(client.startScan).not.toHaveBeenCalled();
        pick('scan.timeframe', '1W');
        pick('scan.within', '5');
        await run();
        expect(requests()).toEqual([
            {
                target: { source: expect.stringContaining('filter(rsi(close, 14) < 30)') },
                params: {},
                timeframe: '1W',
                within: 5,
            },
        ]);
    });

    it('the result says which session it is for', async () => {
        client.startScan.mockResolvedValue(ok({ skipped: { quiet: 118, adjusting: 0 } }));
        show();
        await run();
        screen.getByRole('heading', {
            name: 'RSI 14 dưới 30, khung ngày, trong 1 nến gần nhất',
        });
        const about = document.querySelector('.scan-about p')!.textContent;
        expect(about).toContain(
            'Phiên 29/12/2026: 2 trong 1,650 mã thoả. Bỏ qua 118 mã lâu không giao dịch.',
        );
        expect(about).not.toContain('chưa kết thúc');
        expect(about).not.toContain('tính lại giá');

        client.startScan.mockResolvedValue(
            ok({ skipped: { quiet: 0, adjusting: 3 }, failed: 2, current: 1600 }),
        );
        pick('scan.timeframe', '1M');
        // Đổi cài đặt không đổi điều kiện ghi trên kết quả đang có.
        screen.getByRole('heading', { name: /khung ngày/ });
        await run();
        const month = document.querySelector('.scan-about')!.textContent;
        expect(month).toContain('khung tháng');
        for (const key of ['scan.adjusting', 'scan.broken', 'scan.behind'] as const)
            expect(month).toContain(
                t(key, {
                    count: { 'scan.adjusting': 3, 'scan.broken': 2, 'scan.behind': 50 }[key],
                }),
            );
        expect(month).toContain(t('scan.openBar'));
    });

    it('a formula without a condition is not said to be met by every stock', async () => {
        client.startScan.mockResolvedValue(ok({ total: 3, current: 3, failed: 1 }));
        show();
        await run();
        // Một mã hỏng thì bảng có 2 chứ không phải 3.
        expect(document.querySelector('.scan-about')!.textContent).toContain(
            'Phiên 29/12/2026: bảng có mọi mã tính được (2)',
        );
    });

    it('a finished value is written back as the number it was read as', () => {
        show();
        const level = screen.getByLabelText<HTMLInputElement>(t('scan.value.rsi'));
        for (const [typed, read] of [
            ['1,250', '1250'],
            ['27,5', '27.5'],
            ['abc', 'abc'],
        ] as const) {
            fireEvent.input(level, { target: { value: typed } });
            expect(level.value).toBe(typed);
            fireEvent.change(level);
            expect(level.value).toBe(read);
        }
    });

    it('an empty value is refused, never read as 0', async () => {
        show();
        const level = screen.getByLabelText<HTMLInputElement>(t('scan.value.rsi'));
        for (const [value, why] of [
            ['', 'Nhập một số'],
            ['0', 'Nhập từ 1 trở lên'],
            ['100', 'Nhập từ 99 trở xuống'],
        ] as const) {
            fireEvent.input(level, { target: { value } });
            await run();
            screen.getByText(why);
            expect(level.getAttribute('aria-invalid')).toBe('true');
            expect(document.activeElement).toBe(level);
        }
        expect(client.startScan).not.toHaveBeenCalled();
        fireEvent.input(level, { target: { value: '27.5' } });
        await run();
        expect(requests()).toHaveLength(1);
        expect(requests()[0]!.target).toEqual({ source: expect.stringContaining('< 27.5') });
    });

    it.each([
        ['vi', '2,5'],
        ['en', '2,5'],
        ['vi', '2.5'],
        ['en', '2.5'],
    ] as const)('a value typed key by key keeps its decimal mark: %s %s', async (locale, typed) => {
        show({ locale });
        const words = scanT(locale);
        fireEvent.change(screen.getByLabelText(words('scan.preset')), {
            target: { value: 'volumeSpike' },
        });
        const box = screen.getByLabelText<HTMLInputElement>(words('scan.value.volume'));
        // Ô số của trình duyệt tiếng Anh bỏ mất dấu phẩy.
        expect(box.type).toBe('text');
        for (let n = 0; n <= typed.length; n += 1) {
            fireEvent.input(box, { target: { value: typed.slice(0, n) } });
            expect(box.value).toBe(typed.slice(0, n));
        }
        expect(box.getAttribute('aria-invalid')).toBe('false');
        fireEvent.click(screen.getByRole('button', { name: words('scan.run') }));
        await answer();
        expect(requests()[0]!.target).toEqual({ source: expect.stringMatching(/\b2\.5\b/) });
    });

    it('a monthly average longer than the prices of a scan is refused, with the reason', async () => {
        show();
        pick('scan.preset', 'aboveSma');
        pick('scan.timeframe', '1M');
        const bars = screen.getByLabelText<HTMLInputElement>(t('scan.value.sma'));
        fireEvent.input(bars, { target: { value: '71' } });
        await run();
        expect(client.startScan).not.toHaveBeenCalled();
        screen.getByText(/đường trung bình dài nhất là 70 nến, .* 1,500 phiên/);
        fireEvent.input(bars, { target: { value: '70' } });
        await run();
        expect(requests()).toHaveLength(1);
        // Xét lùi 20 nến thì nến xa nhất còn ít nến trước nó hơn.
        pick('scan.within', '20');
        await run();
        expect(requests()).toHaveLength(1);
        screen.getByText(/dài nhất là 51 nến/);
        pick('scan.timeframe', '1D');
        await run();
        expect(requests()).toHaveLength(2);
    });

    it('Enter in the value field runs, and never stops a scan', async () => {
        client.startScan.mockResolvedValue(ok({ state: 'RUNNING' }));
        show();
        const level = screen.getByLabelText<HTMLInputElement>(t('scan.value.rsi'));
        for (let time = 0; time < 2; time++) {
            fireEvent.keyDown(level, { key: 'Enter' });
            await answer();
        }
        expect(requests()).toHaveLength(1);
        expect(client.cancelScan).not.toHaveBeenCalled();
    });

    it('running without an indicator chosen says so', async () => {
        show();
        pick('scan.source', 'library');
        await run();
        screen.getByText('Chọn một chỉ báo trước.');
        expect(client.startScan).not.toHaveBeenCalled();
        pick('scan.source', 'preset');
        expect(screen.queryByText('Chọn một chỉ báo trước.')).toBeNull();
    });

    it('the result says how far back a match may lie', async () => {
        show();
        await run();
        const about = () => document.querySelector('.scan-about')!.textContent;
        expect(about()).not.toContain('ít nhất một lần');
        pick('scan.within', '20');
        await run();
        expect(about()).toContain(
            'Tính đến phiên 29/12/2026: 2 trong 1,650 mã thoả ít nhất một lần.',
        );
    });

    it('an average takes whole bars, and each condition starts at its own value', async () => {
        show();
        fireEvent.input(screen.getByLabelText(t('scan.value.rsi')), { target: { value: '55' } });
        pick('scan.preset', 'aboveSma');
        const bars = screen.getByLabelText<HTMLInputElement>(t('scan.value.sma'));
        expect(bars.value).toBe('20');
        fireEvent.input(bars, { target: { value: '20.5' } });
        await run();
        screen.getByText('Nhập một số nguyên');
        // Cùng số mặc định: ô vẫn phải bỏ chữ cũ.
        pick('scan.preset', 'belowSma');
        expect(bars.value).toBe('20');
        await run();
        expect(requests()).toHaveLength(1);
    });

    it('progress is announced once in a while, not every second', async () => {
        client.startScan.mockResolvedValue(ok({ state: 'QUEUED', total: 0, ahead: 0 }));
        show();
        const said: string[] = [];
        const spoken = document.querySelector('.scan-results .sr-only')!;
        new MutationObserver(() => said.push(spoken.textContent)).observe(spoken, {
            childList: true,
            characterData: true,
            subtree: true,
        });
        await run();
        for (let done = 0; done < 1000; done += 50) {
            client.scan.mockResolvedValueOnce(ok({ state: 'RUNNING', done, total: 1000 }));
            await answer(1);
            // Con số trên màn hình thì đổi mỗi giây.
            screen.getByText(t('scan.progress', { done, total: '1,000' }), {
                selector: '.scan-progress span',
            });
        }
        expect(new Set(said).size).toBeGreaterThan(2);
        expect(said.length).toBeLessThanOrEqual(6);
        await answer(1);
        expect(spoken.textContent).toContain('Phiên 29/12/2026');
    });

    it('each failure has its own words', async () => {
        show();
        const seen = new Set<string>();
        const codes = [
            ['TOO_MANY_COLUMNS', 'fail.columns'],
            ['NOTHING_TO_SCAN', 'fail.nothing'],
            ['SCAN_BUSY', 'fail.busy'],
            ['SCAN_QUEUE_FULL', 'fail.queue'],
            ['PARAMS_LIMIT', 'fail.paramsLimit'],
            ['PARAMS_INVALID', 'fail.params'],
            ['RUN_TOO_HEAVY', 'fail.heavy'],
            ['RUN_FAILED', 'fail.failed'],
            ['RUNNER_UNAVAILABLE', 'fail.server'],
            ['BARS_CHANGED', 'fail.bars'],
            ['NOT_CAUSAL', 'fail.lastBar'],
            ['signIn', 'fail.session'],
        ] as const;
        for (const [code, key] of codes) {
            client.startScan.mockResolvedValue(no(code));
            await run();
            const text = screen.getByRole('alert').querySelector('p')!.textContent;
            expect(text).toBe(t(key));
            seen.add(text);
        }
        expect(seen.size).toBe(codes.length);

        // Lượt quét hỏng giữa chừng, hạn mức có thời gian chờ, và mã chưa biết.
        client.startScan.mockResolvedValue(ok({ state: 'FAILED', reason: 'TOO_MANY_COLUMNS' }));
        await run();
        screen.getByText(t('fail.columns'));
        client.startScan.mockResolvedValue(no('RATE_LIMITED', 429, { retryAfter: 125 }));
        await run();
        screen.getByText('Bạn đã lọc quá nhiều lần. Thử lại sau 3 phút.');
        client.startScan.mockResolvedValue(no('SOMETHING_NEW', 500));
        await run();
        screen.getByText(t('fail.unknown', { code: 'SOMETHING_NEW' }));
        client.startScan.mockResolvedValue(
            no('SOURCE_INVALID', 400, { position: { line: 3, column: 7 } }),
        );
        await run();
        screen.getByText(`Dòng 3, cột 7: ${t('fail.source')}`);
    });

    it('a lost scan is offered again with the same condition', async () => {
        client.startScan.mockResolvedValue(ok({ state: 'RUNNING' }));
        client.scan.mockResolvedValue(no('NOT_FOUND', 404));
        show();
        await run();
        await answer(1);
        screen.getByText(t('fail.lost'));
        pick('scan.within', '20');
        client.startScan.mockResolvedValue(ok());
        fireEvent.click(button('scan.again'));
        await answer();
        expect(requests()[1]).toEqual(requests()[0]);
        expect(symbols()).toEqual(['AAA', 'FPT']);
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it.each([
        ['RUNNER_UNAVAILABLE', 503],
        ['UNAVAILABLE', 503],
        ['RATE_LIMITED', 429],
        ['SCAN_QUEUE_FULL', 503],
    ] as const)('a server that is busy can be asked again: %s', async (code, http) => {
        client.startScan.mockResolvedValueOnce(no(code, http));
        show();
        await run();
        fireEvent.click(within(screen.getByRole('alert')).getByRole('button'));
        await answer();
        expect(requests()[1]).toEqual(requests()[0]);
        expect(symbols()).toEqual(['AAA', 'FPT']);
    });

    it('a formula that is wrong is not offered again as it is', async () => {
        client.startScan.mockResolvedValue(no('TOO_MANY_COLUMNS'));
        show();
        await run();
        expect(within(screen.getByRole('alert')).queryByRole('button')).toBeNull();
    });

    it('guests read what signing in gives, once', async () => {
        const { unmount } = show();
        screen.getByText(new RegExp(t('scan.signInGives').slice(0, 20)));
        expect(screen.getAllByRole('link', { name: t('scan.signIn') })).toHaveLength(1);
        client.startScan.mockResolvedValue(no('signIn', 401));
        await run();
        expect(screen.getAllByRole('link', { name: t('scan.signIn') })).toHaveLength(1);
        unmount();
        show({ signedIn: true });
        expect(screen.queryByRole('link', { name: t('scan.signIn') })).toBeNull();
    });

    it('the page hears which indicators ran and when the list changed', async () => {
        const [onRan, onListed] = [vi.fn(), vi.fn()];
        show({ onRan, onListed });
        await run();
        expect(onRan).toHaveBeenCalledExactlyOnceWith([{ defId: 'rsi' }]);
        expect(onListed).toHaveBeenCalled();
        onListed.mockClear();
        fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'F' } });
        expect(onListed).toHaveBeenCalled();
        // Có kết quả thì phần cài đặt nhường chỗ.
        expect(document.querySelector<HTMLDetailsElement>('.scan-side')!.open).toBe(false);
    });

    it('an average is handed over with the bars that were asked for', async () => {
        const onRan = vi.fn();
        show({ onRan });
        pick('scan.preset', 'belowSma');
        fireEvent.input(screen.getByLabelText(t('scan.value.sma')), { target: { value: '50' } });
        await run();
        expect(onRan).toHaveBeenLastCalledWith([{ defId: 'sma', params: { length: 50 } }]);
    });

    it('one button starts and stops; the second half of a double click does neither', async () => {
        client.startScan.mockResolvedValue(ok({ state: 'RUNNING' }));
        client.scan.mockResolvedValue(ok({ state: 'RUNNING' }));
        show();
        fireEvent.click(button('scan.run'), { detail: 1 });
        fireEvent.click(button('scan.stop'), { detail: 2 });
        await answer(1);
        expect(client.cancelScan).not.toHaveBeenCalled();
        fireEvent.click(button('scan.stop'), { detail: 1 });
        expect(client.cancelScan).toHaveBeenCalledExactlyOnceWith('a');
        button('scan.run');
        screen.getByText(t('scan.start'));
    });

    it('a quick press right after the one that opened the panel still runs', async () => {
        client.startScan.mockResolvedValue(ok({ state: 'RUNNING' }));
        show();
        // Trình duyệt đếm cả lần bấm nút mở bảng, vì nút ấy vừa ở đúng chỗ này.
        const press = createEvent.click(button('scan.run'), { detail: 2 });
        Object.defineProperty(press, 'timeStamp', { value: performance.now() + 400 });
        fireEvent(button('scan.run'), press);
        await answer(1);
        expect(client.startScan).toHaveBeenCalledOnce();
    });

    it('the second half of a double click on the button that opened the panel does not run', async () => {
        client.startScan.mockResolvedValue(ok({ state: 'RUNNING' }));
        show();
        fireEvent.click(button('scan.run'), { detail: 2 });
        await answer(1);
        expect(client.startScan).not.toHaveBeenCalled();
    });

    it('closing the panel cancels', async () => {
        client.startScan.mockResolvedValue(ok({ state: 'RUNNING' }));
        const { unmount } = show();
        await run();
        unmount();
        expect(client.cancelScan).toHaveBeenCalledExactlyOnceWith('a');
    });

    it('coming back after opening a stock shows the same list, unless somebody else signed in', async () => {
        const rows = [row('AAA', 5), row('ABB', 9), row('FPT', 7)];
        client.startScan.mockResolvedValue(ok({ rows }));
        // Trên điện thoại, mở một mã là gỡ bảng.
        const { unmount } = show();
        pick('scan.preset', 'aboveSma');
        fireEvent.input(screen.getByLabelText(t('scan.value.sma')), { target: { value: '50' } });
        pick('scan.timeframe', '1W');
        pick('scan.within', '5');
        await run();
        fireEvent.click(screen.getByRole('button', { name: 'RSI' }));
        fireEvent.click(screen.getByRole('button', { name: 'RSI' }));
        fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'A' } });
        expect(symbols()).toEqual(['ABB', 'AAA']);
        const title = screen.getByRole('heading').textContent;
        unmount();

        const onRan = vi.fn();
        const again = show({ onRan });
        await answer();
        expect(symbols()).toEqual(['ABB', 'AAA']);
        // Biểu đồ cạnh kết quả cũ cũng phải cho thấy đúng chỉ báo ấy.
        expect(onRan).toHaveBeenCalledExactlyOnceWith([{ defId: 'sma', params: { length: 50 } }]);
        expect(screen.getByRole('heading').textContent).toBe(title);
        expect(client.startScan).toHaveBeenCalledTimes(1);
        await run();
        expect(requests()[1]).toEqual(requests()[0]);
        again.unmount();

        nextAccount();
        show();
        screen.getByText(t('scan.start'));
        expect(screen.getByLabelText<HTMLSelectElement>(t('scan.preset')).value).toBe('rsiBelow');
    });
});

it('a new formula opens the settings above the results of the last one', async () => {
    client.startScan.mockResolvedValue(ok());
    const side = () => document.querySelector<HTMLDetailsElement>('.scan-side')!;
    const [target, setTarget] = createSignal<ScanPanelProps['target']>(null);
    const props = {
        get target() {
            return target();
        },
    };
    const first = show(props);
    await run();
    expect(side().open).toBe(false);
    setTarget({ defId: 'lib:7', params: {}, name: 'Của An' });
    expect(side().open).toBe(true);
    first.unmount();
    // Từ thư viện tới: kết quả của lần trước còn đó.
    show(props);
    expect([symbols().length, side().open]).toEqual([2, true]);
});

describe('where the formula comes from', () => {
    it('a linked formula is sent only once it has loaded, with the inputs it has then', async () => {
        const live = { name: '', params: {} };
        const target = {
            defId: 'lib:7' as const,
            get name() {
                return live.name;
            },
            get params() {
                return live.params;
            },
        };
        const { serverTarget, unmount } = show({ target });
        let loaded!: (value: Awaited<ReturnType<Workbench['serverTarget']>>) => void;
        serverTarget.mockReturnValue(new Promise((resolve) => (loaded = resolve)));
        await run();
        await answer(5);
        expect(client.startScan).not.toHaveBeenCalled();
        Object.assign(live, { name: 'Của An', params: { length: 9 } });
        loaded({ target: { versionId: 7 }, hidden: false });
        await answer();
        expect(requests()).toEqual([
            { target: { versionId: 7 }, params: { length: 9 }, timeframe: '1D', within: 1 },
        ]);
        screen.getByRole('heading', { name: /^Của An \(9\), khung/ });

        // Bảng gỡ thì terminal bỏ `target`; mở lại vẫn lọc được đúng công thức đó.
        unmount();
        show();
        const source = screen.getByLabelText<HTMLSelectElement>(t('scan.source'));
        expect(source.selectedOptions[0]!.textContent).toBe('Vừa chọn: Của An (9)');
    });

    const card = (n: number, patch: Partial<IndicatorCard> = {}): IndicatorCard => ({
        indicatorId: n,
        slug: `slug_${n}`,
        name: `Chỉ báo ${n}`,
        summary: '',
        category: 'TREND',
        visibility: 'OPEN',
        author: { handle: 'an', displayName: 'An' },
        latestVersionId: n * 10,
        latestVersion: '1.0.0',
        publishedAt: '2026-12-01T00:00:00Z',
        useCount: n,
        likeCount: 0,
        derivedFrom: null,
        signals: ['FILTER'],
        ...patch,
    });
    const library = (filter: IndicatorCard[], column: IndicatorCard[] = []) =>
        vi.mocked(searchLibrary).mockImplementation(async ({ signal }) => ({
            ok: true,
            data: { items: signal === 'FILTER' ? filter : column, nextCursor: null },
        }));

    it('a library indicator that can filter or has columns is run by its version', async () => {
        library([card(1), card(2)], [card(2), card(3)]);
        const { serverTarget } = show();
        pick('scan.source', 'library');
        await answer();
        expect(screen.getAllByRole('option', { name: /Chỉ báo \d/ })).toHaveLength(3);
        fireEvent.click(screen.getByRole('option', { name: /Chỉ báo 3/ }));
        expect(document.activeElement).toBe(button('scan.other'));
        await run();
        expect(requests()[0]).toMatchObject({ target: { versionId: 30 }, params: {} });
        expect(serverTarget).not.toHaveBeenCalled();
        fireEvent.click(button('scan.other'));
        expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Thư viện' }));
    });

    it('a hidden formula asks guests to sign in', async () => {
        library([card(1, { visibility: 'PROTECTED' })]);
        const { unmount } = show();
        pick('scan.source', 'library');
        await answer();
        fireEvent.click(screen.getByRole('option', { name: /Chỉ báo 1/ }));
        screen.getByText(t('scan.guest'));
        const link = screen.getByRole('link', { name: t('scan.signIn') });
        // Đăng nhập xong thì bảng lọc mở lại với chính chỉ báo này.
        const next = new URL(link.getAttribute('href')!, 'https://merix.vn').searchParams;
        expect(next.get('next')).toBe(
            `${location.pathname}${location.search}#scan=${card(1).latestVersionId}`,
        );
        expect(button('scan.run').disabled).toBe(true);
        unmount();

        // Chưa biết trước: công thức mở gọi một chỉ báo ẩn. Không gửi gì đi.
        const target = { defId: 'lib:7' as const, params: {}, name: 'Của An' };
        const { serverTarget } = show({ target });
        serverTarget.mockResolvedValue({ target: { versionId: 7 }, hidden: true });
        await run();
        screen.getByText(t('scan.guest'));
        expect(screen.getByRole('link', { name: t('scan.signIn') }).getAttribute('href')).toMatch(
            /%23scan%3D7$/,
        );
        expect(client.startScan).not.toHaveBeenCalled();
        cleanup();

        show({ target, signedIn: true }).serverTarget.mockResolvedValue({
            target: { versionId: 7 },
            hidden: true,
        });
        await run();
        expect(client.startScan).toHaveBeenCalledTimes(1);
    });

    const broken = (reason: FailureReason): UserInfo => ({
        ...failed(reason),
        state: 'failed',
        rev: 1,
        name: null,
    });
    it.each([
        ['missing', 'Chỉ báo của người dùng: không tìm thấy trong thư viện.'],
        ['removed', 'Chỉ báo của người dùng: đã bị gỡ khỏi MERIX.'],
    ] as const)(
        'a link to a %s version says so and leaves the other sources',
        async (why, text) => {
            const target = { defId: 'lib:7' as const, params: {}, name: '' };
            const { serverTarget } = show({ target }, { 'lib:7': broken(why) });
            serverTarget.mockResolvedValue(failed(why));
            screen.getByText(text);
            const source = screen.getByLabelText<HTMLSelectElement>(t('scan.source'));
            expect(source.selectedOptions[0]!.textContent).toBe('Vừa chọn: Chỉ báo của người dùng');
            await run();
            // Một câu, một lần.
            expect(screen.getAllByText(text)).toHaveLength(1);
            expect(client.startScan).not.toHaveBeenCalled();
            pick('scan.source', 'preset');
            expect(screen.queryByText(text)).toBeNull();
            await run();
            expect(symbols()).toEqual(['AAA', 'FPT']);
        },
    );

    it('a formula that did not load is loaded again when asked to run', async () => {
        const target = { defId: 'lib:7' as const, params: {}, name: '' };
        const { host, change } = fakeUserHost({ 'lib:7': broken('offline') });
        const retry = vi.fn(() => change('lib:7', ready({ name: 'Của An' })));
        const serverTarget = async () => ({ target: { versionId: 7 }, hidden: false });
        show({
            target,
            loadHost: async () => ({ ...host, retry, serverTarget }) as unknown as Workbench,
        });
        setUserHost(host);
        await run();
        expect(retry).toHaveBeenCalledExactlyOnceWith('lib:7');
        expect(requests()).toHaveLength(1);
    });

    it('a draft runs with the inputs it still has', async () => {
        const draft = newDraft({ name: 'Nháp A', source: 'filter(true)' });
        saveDraft({ ...draft, params: { length: 9, gone: 1 } }, localStorage);
        const defId = `custom:${draft.id}` as const;
        const length = {
            name: 'length',
            type: { kind: 'int' },
            defaultValue: 14,
        } as unknown as Extract<UserInfo, { state: 'ready' }>['inputs'][number];
        const { serverTarget } = show({}, { [defId]: ready({ inputs: [length] }) });
        pick('scan.source', 'mine');
        await run();
        expect(serverTarget).toHaveBeenCalledWith(defId);
        expect(requests()[0]).toMatchObject({
            target: { source: 'filter(true)' },
            params: { length: 9 },
        });
        expect(requests()[0]!.params).not.toHaveProperty('gone');
        screen.getByRole('heading', { name: /^Nháp A \(9\), khung/ });

        serverTarget.mockResolvedValue(failed('compile'));
        await run();
        screen.getByText('Nháp A: công thức có lỗi.');
    });

    it('the selected chart offers only what can screen', () => {
        const indicators = [
            { id: 'sma:a', defId: 'sma' },
            { id: 'lib:1:a', defId: 'lib:1' },
            { id: 'lib:2:a', defId: 'lib:2' },
        ];
        const slots = DEFAULT_WORKSPACE.slots.map((slot, i) =>
            i === 0 ? { ...slot, indicators } : slot,
        );
        localStorage.setItem(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, slots }));
        show(
            {},
            {
                'lib:1': ready({ name: 'Chỉ vẽ', signals: ['BUY'] }),
                'lib:2': ready({ name: 'Lọc được', signals: ['COLUMN'] }),
            },
        );
        pick('scan.source', 'chart');
        const options = within(screen.getByLabelText(t('scan.indicator'))).getAllByRole('option');
        expect(options.map((option) => option.textContent)).toEqual(['Lọc được']);
    });

    it('beside a chart it offers what is on that chart, not what is saved, and hands over its inputs', async () => {
        const len = {
            name: 'len',
            type: { kind: 'number' },
            defaultValue: 20,
        } as unknown as Extract<UserInfo, { state: 'ready' }>['inputs'][number];
        const [onChart, setOnChart] = createSignal([
            { id: 'lib:2:a', defId: 'lib:2' as const, params: { len: 50 } },
        ]);
        const saved = { id: 'lib:2:a', defId: 'lib:2', params: { len: 20 } };
        const slots = DEFAULT_WORKSPACE.slots.map((slot) => ({ ...slot, indicators: [saved] }));
        localStorage.setItem(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, slots }));
        const onRan = vi.fn();
        show(
            { chartIndicators: onChart, onRan },
            {
                'lib:2': ready({ name: 'Breakout', signals: ['FILTER'], inputs: [len] }),
                'lib:3': ready({ name: 'Mới thêm', signals: ['FILTER'] }),
            },
        );
        pick('scan.source', 'chart');
        await run();
        expect(requests()[0]!.params).toEqual({ len: 50 });
        expect(onRan).toHaveBeenCalledExactlyOnceWith([{ defId: 'lib:2', params: { len: 50 } }]);
        setOnChart([...onChart(), { id: 'lib:3:a', defId: 'lib:3' as never, params: { len: 1 } }]);
        const options = within(screen.getByLabelText(t('scan.indicator'))).getAllByRole('option');
        expect(options.map((option) => option.textContent)).toEqual(['Breakout', 'Mới thêm']);
    });

    it('signing in keeps the formula of the editor', async () => {
        const target = { defId: 'custom:preview' as const, params: {}, name: 'Nháp' };
        const { serverTarget } = show({ target });
        serverTarget.mockResolvedValue({ target: { source: 'x' }, hidden: true });
        await run();
        expect(screen.getByRole('link', { name: t('scan.signIn') }).getAttribute('href')).toMatch(
            /%23scan%3Dformula$/,
        );
    });

    it('the result names the inputs that were sent', async () => {
        const indicators = [
            { id: 'lib:2:a', defId: 'lib:2', params: { len: 14 } },
            { id: 'lib:2:b', defId: 'lib:2', params: { len: 0.5 } },
        ];
        const slots = DEFAULT_WORKSPACE.slots.map((slot, i) =>
            i === 0 ? { ...slot, indicators } : slot,
        );
        localStorage.setItem(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, slots }));
        const len = {
            name: 'len',
            type: { kind: 'number' },
            defaultValue: 20,
        } as unknown as Extract<UserInfo, { state: 'ready' }>['inputs'][number];
        show({}, { 'lib:2': ready({ name: 'Breakout', signals: ['FILTER'], inputs: [len] }) });
        pick('scan.source', 'chart');
        const select = screen.getByLabelText<HTMLSelectElement>(t('scan.indicator'));
        expect([...select.options].map((option) => option.textContent)).toEqual([
            'Breakout (14)',
            'Breakout (0.5)',
        ]);
        pick('scan.indicator', '1');
        await run();
        expect(requests()[0]!.params).toEqual({ len: 0.5 });
        const title = 'Breakout (0.5), khung ngày, trong 1 nến gần nhất';
        screen.getByRole('heading', { name: title });
        // Chọn cái kia mà chưa chạy: bảng vẫn là của cái đã chạy.
        pick('scan.indicator', '0');
        screen.getByRole('heading', { name: title });
    });

    it('what the editor or a link brings is chosen, and its name may come later', () => {
        const [name, setName] = createSignal('');
        const [target, setTarget] = createSignal<ScanPanelProps['target']>(null);
        const { host } = fakeUserHost();
        render(() => (
            <ScanPanel
                locale="vi"
                target={target()}
                signedIn={false}
                loadHost={async () => host as Workbench}
                addToWatchlist={() => {}}
                removeFromWatchlist={() => {}}
                watchlist={() => []}
                watchlistId=""
                watchlistName=""
            />
        ));
        const source = screen.getByLabelText<HTMLSelectElement>(t('scan.source'));
        expect(source.value).toBe('preset');
        setTarget({
            defId: 'lib:7',
            params: {},
            get name() {
                return name();
            },
        });
        expect(source.value).toBe('given');
        expect(source.selectedOptions[0]!.textContent).toBe('Đang mở công thức…');
        setName('Của An');
        expect(source.selectedOptions[0]!.textContent).toBe('Vừa chọn: Của An');
        setTarget(null);
        expect(source.value).toBe('preset');
    });
});

describe('the table', () => {
    const board = (items: Partial<BoardItem>[]) => ({ items: items.map(boardItem) });
    const press = (name: string) =>
        fireEvent.click(within(screen.getByRole('table')).getByRole('button', { name }));

    it('sorting keeps blanks at the bottom', async () => {
        client.startScan.mockResolvedValue(
            ok({ rows: [row('AAA', null), row('BBB', 30), row('CCC', 9), row('DDD', 100)] }),
        );
        show();
        await run();
        press('RSI');
        expect(symbols()).toEqual(['CCC', 'BBB', 'DDD', 'AAA']);
        expect(screen.getByRole('columnheader', { name: /RSI/ }).getAttribute('aria-sort')).toBe(
            'ascending',
        );
        press('RSI');
        expect(symbols()).toEqual(['DDD', 'BBB', 'CCC', 'AAA']);
        press('RSI');
        expect(symbols()).toEqual(['AAA', 'BBB', 'CCC', 'DDD']);
        expect(cells('AAA')[1]).toBe('');
        expect(cells('CCC')[1]).toBe('9.00');
    });

    it('a column title is shown as text', async () => {
        const title = '<img src=x onerror=alert(1)>';
        client.startScan.mockResolvedValue(ok({ columns: [column(title)] }));
        show();
        await run();
        screen.getByRole('columnheader', { name: title });
        expect(document.querySelector('.scan img')).toBeNull();
    });

    const heads = () => screen.getAllByRole('columnheader').map((head) => head.textContent);

    it('a ready-made condition shows the close once, on the page and in the file', async () => {
        client.startScan.mockResolvedValue(ok({ columns: [column('Close')] }));
        show();
        await run();
        expect(heads()).toEqual(['Mã', 'Đóng cửa', 'Hôm nay', 'Giá trị (tỷ)']);
        const csv = await saved(() => fireEvent.click(button('scan.csv')));
        expect(csv.split('\n')[0]).toBe('Mã,Ngày,Đóng cửa,Khối lượng');
    });

    it('the date is a column only where rows can differ in it; the close too, or where no chart is', async () => {
        show();
        await run();
        expect(heads()).not.toContain('Ngày');
        const close = () => screen.getByRole('columnheader', { name: 'Đóng cửa' });
        expect(close().className).toContain('scan-narrow');
        expect(cells('FPT')[0]).toBe('10.00');
        pick('scan.within', '5');
        await run();
        expect(heads().slice(1, 3)).toEqual(['Ngày', 'Đóng cửa']);
        expect(close().className).not.toContain('scan-narrow');
        expect(cells('FPT')[0]).toBe('29/12/2026');
    });

    it('a formula cell cannot run in a spreadsheet', async () => {
        client.startScan.mockResolvedValue(
            ok({
                columns: [
                    column('=HYPERLINK("http://x")'),
                    column('@SUM(A1)'),
                    column('d', { format: 'date' }),
                ],
                rows: [
                    row('FPT', 0, {
                        volume: null,
                        values: [-1.5, null, Date.parse('2026-12-01T00:00:00+07:00')],
                    }),
                ],
            }),
        );
        show();
        await run();
        const csv = await saved(() => fireEvent.click(button('scan.csv')));
        expect(csv.split('\n')).toEqual([
            `Mã,Ngày,Đóng cửa,Khối lượng,"'=HYPERLINK(""http://x"")",'@SUM(A1),d`,
            'FPT,2026-12-29,10,,-1.5,,2026-12-01',
            '',
        ]);
    });

    it('1,792 rows draw 100 at a time', async () => {
        const rows = Array.from({ length: 1792 }, (_, i) =>
            row(`S${String(i).padStart(4, '0')}`, i),
        );
        client.startScan.mockResolvedValue(ok({ rows, total: 1792, current: 1792 }));
        show();
        await run();
        expect(symbols()).toHaveLength(100);
        fireEvent.click(screen.getByRole('button', { name: 'Hiện thêm 100 mã (còn 1,692)' }));
        expect(symbols()).toHaveLength(200);
        // Tìm ra danh sách khác thì về 100 dòng đầu, và tìm trong cả bảng.
        const box = screen.getByRole('searchbox', { name: t('scan.search') });
        fireEvent.input(box, { target: { value: 's17' } });
        expect(symbols()).toHaveLength(92);
        fireEvent.input(box, { target: { value: '' } });
        expect(symbols()).toHaveLength(100);
        const csv = await saved(() => fireEvent.click(button('scan.csv')));
        expect(csv.trimEnd().split('\n')).toHaveLength(1793);
    });

    it('a row links to its stock and names it for the page around', async () => {
        show();
        await run();
        const link = screen.getByRole('link', { name: 'FPT' });
        expect(link.getAttribute('href')).toBe('/asset/FPT');
        expect(link.closest('tr')!.dataset['s']).toBe('FPT');
    });

    it('today comes from the price board, and the most traded stand first', async () => {
        vi.mocked(getMarket).mockResolvedValue(
            board([
                { symbol: 'TA', valueVnd: 2e9, changePct: -1.25, tone: 'DOWN' },
                { symbol: 'TB', valueVnd: 1_234.5e9, changePct: 6.9, tone: 'CEILING' },
            ]),
        );
        client.startScan.mockResolvedValue(
            ok({ rows: [row('TA', 1), row('TB', 2), row('TC', 3)] }),
        );
        show();
        await run();
        expect(symbols()).toEqual(['TB', 'TA', 'TC']);
        const tone = (symbol: string) => screen.getByRole('link', { name: symbol }).className;
        expect([tone('TA'), tone('TB'), tone('TC')]).toEqual(['tone-down', 'tone-ceiling', '']);
        expect(cells('TA')[2]).toContain('\u22121.25');
        expect(cells('TB')[3]).toMatch(/^1,23[45]/);
    });

    it('adding all says how many did not fit', async () => {
        const rows = Array.from({ length: 105 }, (_, i) => row(`S${i}`, i));
        client.startScan.mockResolvedValue(ok({ rows }));
        const { list, setList } = show();
        setList(['S1', 'VNM']);
        await run();
        fireEvent.click(button('scan.addAll'));
        expect(list()).toHaveLength(100);
        screen.getByText(
            'Đã thêm 98 mã vào danh mục “Danh mục của tôi”. 6 mã không thêm được: mỗi danh mục có tối đa 100 mã.',
        );
        fireEvent.click(screen.getByLabelText(t('scan.listOnly', { list: 'Danh mục của tôi' })));
        expect(symbols()).toHaveLength(99);
        fireEvent.click(button('scan.addAll'));
        screen.getByText(t('scan.present', { list: 'Danh mục của tôi' }));
    });

    it('adding all can be undone, and takes out only what it added', async () => {
        const { list, setList, setListId } = show();
        setList(['FPT', 'VNM']);
        await run();
        fireEvent.click(button('scan.addAll'));
        expect(list()).toEqual(['FPT', 'VNM', 'AAA']);
        fireEvent.click(button('scan.undo'));
        expect(list()).toEqual(['FPT', 'VNM']);
        screen.getByText('Đã bỏ 1 mã vừa thêm.');
        expect(screen.queryByRole('button', { name: t('scan.undo') })).toBeNull();
        expect(document.activeElement).toBe(button('scan.addAll'));
        // Mã vừa thêm đã bị bỏ ở danh mục: không còn gì để hoàn tác.
        fireEvent.click(button('scan.addAll'));
        setList(['FPT']);
        expect(screen.queryByRole('button', { name: t('scan.undo') })).toBeNull();
        // Đã sang danh mục khác thì không bỏ gì khỏi nó.
        fireEvent.click(button('scan.addAll'));
        button('scan.undo');
        setListId('b');
        expect(screen.queryByRole('button', { name: t('scan.undo') })).toBeNull();
        expect(screen.queryByText(/^Đã thêm/)).toBeNull();
    });

    const offered = () =>
        [...screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sàn' }).options].map(
            (option) => option.textContent,
        );
    const onExchange = (exchanges: Record<string, BoardItem['exchange']>) =>
        board(Object.entries(exchanges).map(([symbol, exchange]) => ({ symbol, exchange })));

    it('only the exchanges in the result are offered, and one that is gone lets go', async () => {
        const market = vi.mocked(getMarket);
        market.mockResolvedValue(onExchange({ EA: 'HSX', EB: 'UPCOM', EC: 'HSX' }));
        client.startScan.mockResolvedValue(
            ok({ rows: [row('EA', 1), row('EB', 2), row('EC', 3)] }),
        );
        show();
        await run();
        expect(offered()).toEqual(['Mọi sàn', 'HOSE', 'UPCoM']);
        const exchange = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sàn' });
        fireEvent.change(exchange, { target: { value: 'UPCOM' } });
        expect(symbols()).toEqual(['EB']);
        expect(market).toHaveBeenCalledTimes(1);

        let reply!: (page: unknown) => void;
        market.mockReturnValue(new Promise((resolve) => (reply = resolve)));
        client.startScan.mockResolvedValue(ok({ rows: [row('EC', 1), row('ED', 2)] }));
        await run();
        // Ô vẫn ghi UPCoM mà bảng chưa lọc được: hai nút làm việc trên bảng thì phải chờ.
        expect([button('scan.addAll').disabled, button('scan.csv').disabled]).toEqual([true, true]);
        reply(onExchange({ EC: 'HSX', ED: 'HSX' }));
        await answer();
        expect([exchange.value, offered()]).toEqual(['', ['Mọi sàn', 'HOSE']]);
        expect(symbols()).toEqual(['EC', 'ED']);
        expect([button('scan.addAll').disabled, button('scan.csv').disabled]).toEqual([
            false,
            false,
        ]);
    });

    it('a price board that did not load leaves the result, and is asked for again', async () => {
        const market = vi.mocked(getMarket);
        market.mockRejectedValueOnce(new Error('offline'));
        client.startScan.mockResolvedValue(ok({ rows: [row('FA', 1), row('FB', 2)] }));
        show();
        await run();
        const again = within(screen.getByRole('alert')).getByRole('button');
        expect(symbols()).toEqual(['FA', 'FB']);
        expect(button('scan.csv').disabled).toBe(false);
        market.mockResolvedValue(onExchange({ FA: 'HSX', FB: 'HNX' }));
        fireEvent.click(again);
        await answer();
        expect(offered()).toEqual(['Mọi sàn', 'HOSE', 'HNX']);
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
