// @vitest-environment happy-dom
/** Script của trang Thị trường: mã đang theo dõi ngoài 250 mã, tên danh mục, và phiên của hai bên. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslations } from '@core/i18n';
import type { BoardItem, MarketBoard } from '@core/api/marketBoard';
import { rowHtml } from './boardTable';
import { TABS } from './boardState';
import { boardForecast } from '../../forecast/m0View';
import { boardItem, marketBoard } from './fixture';

// happy-dom chưa có `rows` ở `<tbody>`.
Object.defineProperty(HTMLTableSectionElement.prototype, 'rows', {
    get(this: HTMLElement) {
        return this.querySelectorAll('tr');
    },
});

const store = () => {
    const kept = new Map<string, string>();
    return {
        getItem: (k: string) => kept.get(k) ?? null,
        setItem: (k: string, v: string) => void kept.set(k, v),
        removeItem: (k: string) => void kept.delete(k),
    };
};
const watch = (...lists: { name?: string; symbols: string[] }[]) =>
    localStorage.setItem(
        'merix.watchlists',
        JSON.stringify({
            version: 1,
            lists: lists.map((l, i) => ({
                id: i ? `w-${i}` : 'default',
                name: l.name ?? '',
                symbols: l.symbols,
                sort: null,
            })),
            active: lists.length - 1,
            columns: null,
        }),
    );

let answer: () => MarketBoard | null;
let asked: string[];
let reload: ReturnType<typeof vi.spyOn>;
const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const shown = () =>
    [...document.querySelectorAll<HTMLElement>('tbody tr')]
        .filter((r) => !r.hidden && !r.closest('[hidden]'))
        .map((r) => r.dataset.s);

/** Trang như máy chủ dựng, một mã VIC, rồi chạy script. */
async function open(items: BoardItem[] = [boardItem()], said = '', count = '', over = {}) {
    const { forecast, staleFrom, age } = {
        forecast: '2026-12-30',
        staleFrom: '2026-12-31T02:00:00Z',
        age: 'fresh',
        ...over,
    };
    const t = useTranslations('vi');
    document.body.innerHTML = `
        ${TABS.map((tab) => `<button data-tab="${tab}"></button>`).join('')}
        <input id="global-search" />
        <select id="sector-select"><option value=""></option></select>
        <span id="board-count"${count && ' data-search="x"'}>${count}</span>
        <div id="board" tabindex="0">
            <p id="board-list" hidden></p>
            <p id="board-empty"${said ? '' : ' hidden'}>${said}</p>
            <table data-session="2026-12-30" data-foreign="2026-12-30" data-forecast="${forecast}"${staleFrom && ` data-stale-from="${staleFrom}"`}${age && ` data-age="${age}"`}><thead></thead><tbody>${items
                .map((i) => rowHtml(i, t))
                .join('')}</tbody></table>
            <p id="board-missing" hidden><span></span><button hidden>Thử lại</button></p>
        </div>`;
    vi.resetModules();
    await import('./boardPage');
}
const tab = (name: string) => $(`[data-tab="${name}"]`).click();

beforeEach(() => {
    document.documentElement.lang = 'vi';
    history.replaceState(null, '', '/');
    vi.stubGlobal('localStorage', store());
    vi.stubGlobal('sessionStorage', store());
    asked = [];
    answer = () => marketBoard({ items: [boardItem({ symbol: 'ZZX' })] });
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            asked.push(new URL(url, 'http://x').searchParams.get('symbols')!);
            const board = answer();
            return Response.json(board ?? {}, { status: board ? 200 : 503 });
        }),
    );
    reload = vi.spyOn(location, 'reload').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('loads the watched stocks outside the board once, and names those without a price', async () => {
    watch({ symbols: ['VIC', 'ZZX', 'ABC'] });
    await open();
    expect(asked).toEqual([]);
    tab('watch');
    await vi.waitFor(() => expect(shown().sort()).toEqual(['VIC', 'ZZX']));
    expect(asked).toEqual(['ZZX,ABC']);
    expect($('#board-missing span').textContent).toBe('Không có giá cổ phiếu ở phiên này: ABC.');
    expect($('#board-missing button').hidden).toBe(true);
    expect($('#board-count').textContent).toBe('2 mã đang theo dõi');
    expect($('#board-list').hidden).toBe(true);
    tab('active');
    expect(shown()).toEqual(['VIC']);
    tab('watch');
    expect(asked).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
});

it('a failed load says so with a button that tries again', async () => {
    watch({ symbols: ['ZZX'] });
    answer = () => null;
    await open();
    tab('watch');
    const retry = $('#board-missing button');
    await vi.waitFor(() => expect(retry.hidden).toBe(false));
    expect($('#board-missing span').textContent).toBe('Không tải được dữ liệu.');
    expect($('#board-empty').hidden).toBe(true);
    answer = () => marketBoard({ items: [boardItem({ symbol: 'ZZX' })] });
    retry.click();
    expect($('#board-empty').textContent).toBe('Đang tải dữ liệu…');
    await vi.waitFor(() => expect(shown()).toEqual(['ZZX']));
    expect($('#board-missing').hidden).toBe(true);
});

it.each([
    { tradingDate: '2026-12-31' },
    { foreignDate: '2026-12-31' },
    { forecastSession: '2026-12-31' },
])(
    'rows of another session never join the page: %o reloads it, at most once a minute',
    async (newer) => {
        watch({ symbols: ['VIC', 'ZZX'] });
        answer = () => marketBoard({ ...newer, items: [boardItem({ symbol: 'ZZX' })] });
        await open();
        tab('watch');
        await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
        expect(shown()).toEqual(['VIC']);
        // Máy chủ còn giữ bảng cũ: trang mới lại lệch, và lần này chỉ báo lỗi.
        await open();
        tab('watch');
        await vi.waitFor(() => expect($('#board-missing button').hidden).toBe(false));
        expect(shown()).toEqual(['VIC']);
        expect(reload).toHaveBeenCalledOnce();
    },
);

describe('a page left open', () => {
    const HOUR = 12;
    const S30 = { forecastSession: '2026-12-30', staleFrom: '2026-12-31T02:00:00Z' };
    const S31 = { forecastSession: '2026-12-31', staleFrom: '2027-01-04T02:00:00Z' };
    /** Đồng hồ của người xem chạy trước máy chủ bao nhiêu. */
    let ahead = 0;
    const at = (time: string) => vi.setSystemTime(Date.parse(time) + ahead);
    /** Trang như máy chủ viết ra lúc này, theo đồng hồ của nó. */
    const render = () => {
        // Trang trước đã đóng.
        const now = Date.now();
        vi.clearAllTimers(); // Lệnh này còn đặt đồng hồ về lúc đầu.
        vi.setSystemTime(now);
        const board = answer()!;
        const { age } = boardForecast('vi', board, Date.now() - ahead);
        return open(board.items, '', '', {
            forecast: board.forecastSession ?? '',
            staleFrom: board.staleFrom ?? '',
            age: age ?? '',
        });
    };
    /** Để yên qua `rounds` lượt năm phút; mỗi lần trang tự tải lại thì dựng lại nó. Trả số lần tải lại. */
    async function wait(rounds: number) {
        const before = reload.mock.calls.length;
        for (let i = 0; i < rounds; i++) {
            const had = reload.mock.calls.length;
            await vi.advanceTimersByTimeAsync(300_000);
            if (reload.mock.calls.length === had) continue;
            await render();
        }
        return reload.mock.calls.length - before;
    }
    beforeEach(() => {
        ahead = 0;
        vi.useFakeTimers({
            toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
        });
        answer = () => marketBoard(S30);
    });
    afterEach(() => vi.useRealTimers());

    it('opened at 08:30: asks from 08:40, reloads once for the new forecast, then stays quiet', async () => {
        at('2026-12-31T01:30:00Z');
        await render();
        expect(await wait(1)).toBe(0);
        expect(asked).toEqual([]);
        expect(await wait(1)).toBe(0);
        expect(asked).toHaveLength(1);
        answer = () => marketBoard(S31);
        expect(await wait(2)).toBe(1);
        const quiet = asked.length;
        expect(await wait(6 * HOUR)).toBe(0);
        expect(asked).toHaveLength(quiet);
    });

    it('nothing published: one reload at 09:00 and one on the next day, a weekend too', async () => {
        at('2026-12-31T01:50:00Z');
        await render();
        expect(await wait(14 * HOUR)).toBe(1);
        expect($('table').dataset.age).toBe('missed');
        expect(await wait(3 * HOUR)).toBe(1);
        expect($('table').dataset.age).toBe('old');
        // Thứ Sáu 1/1/2027 lỡ, trang để mở tới thứ Bảy.
        answer = () =>
            marketBoard({ forecastSession: '2026-12-31', staleFrom: '2027-01-01T02:00:00Z' });
        at('2027-01-01T16:00:00Z');
        await render();
        expect(await wait(3 * HOUR)).toBe(1);
        expect($('table').dataset.age).toBe('old');
    });

    it('nothing published and no row with a number: at most one reload in six hours', async () => {
        const items = [boardItem({ forecastState: 'ABSTAIN', probabilityUp: null })];
        answer = () => marketBoard({ ...S30, items });
        at('2026-12-31T01:50:00Z');
        await render();
        expect(await wait(6 * HOUR)).toBe(1);
    });

    it('a clock three hours ahead of the server: at most one reload until the server gets there', async () => {
        ahead = 3 * 3_600_000;
        at('2026-12-30T22:55:00Z');
        await render();
        expect(await wait(3 * HOUR)).toBe(1);
        expect($('table').dataset.age).toBe('fresh');
        // Có dự báo mới thì vẫn nhận được.
        answer = () => marketBoard(S31);
        expect(await wait(3 * HOUR)).toBe(1);
        expect($('table').dataset.forecast).toBe('2026-12-31');
    });

    it('without a place to remember the reload, never reloads', async () => {
        vi.stubGlobal('sessionStorage', undefined);
        at('2026-12-31T01:50:00Z');
        await render();
        expect(await wait(6 * HOUR)).toBe(0);
    });

    it('waits while something is being typed or a dialog is open, and asks at the next round', async () => {
        at('2026-12-31T01:39:00Z');
        await render();
        answer = () => marketBoard(S31);
        const search = $('#global-search') as HTMLInputElement;
        search.focus();
        expect(await wait(2)).toBe(0);
        search.blur();
        search.value = 'hoa ph';
        expect(await wait(2)).toBe(0);
        search.value = '';
        document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>');
        expect(await wait(2)).toBe(0);
        expect(asked).toEqual([]);
        $('[role="dialog"]').remove();
        // Hỏi xong rồi mới bắt đầu gõ: cũng không tải lại.
        await vi.advanceTimersByTimeAsync(300_000);
        expect(asked).toHaveLength(1);
        search.value = 'hoa';
        await vi.advanceTimersByTimeAsync(60_000);
        expect(reload).not.toHaveBeenCalled();
        search.value = '';
        expect(await wait(2)).toBe(1);
    });

    it('a server that is down does not cost the reader the page', async () => {
        at('2026-12-31T01:50:00Z');
        await render();
        answer = () => null;
        expect(await wait(HOUR)).toBe(0);
        answer = () => marketBoard(S30);
        expect(await wait(2)).toBe(1);
    });

    it('opened before the very first publication: asks between 08:40 and 09:00 only', async () => {
        answer = () => marketBoard({ forecastSession: null, staleFrom: null });
        at('2027-01-04T01:21:00Z');
        await render();
        expect(await wait(2 * HOUR)).toBe(0);
        expect(asked).toHaveLength(4);
        at('2027-01-05T01:39:00Z');
        await render();
        answer = () =>
            marketBoard({ forecastSession: '2027-01-05', staleFrom: '2027-01-06T02:00:00Z' });
        expect(await wait(2)).toBe(1);
    });
});

it('names the open list when there is more than one', async () => {
    watch({ symbols: ['VIC'] }, { name: 'Riêng', symbols: [] });
    await open();
    tab('watch');
    expect($('#board-empty').textContent).toContain('Danh mục “Riêng” chưa có mã nào.');
    expect($('#board-list').hidden).toBe(true);
    tab('active');
    $('[data-star="VIC"]').click();
    tab('watch');
    expect(shown()).toEqual(['VIC']);
    expect($('#board-list').textContent).toBe('1 mã trong danh mục “Riêng”');
    expect($('#board-list').hidden).toBe(false);
    expect($('#board-count').textContent).toBe($('#board-list').textContent);
});

it('keeps the sentence and the heading of the server away from the watch tab only', async () => {
    watch({ symbols: ['VIC'] });
    await open([], 'Chưa có số liệu phiên nào.');
    tab('up');
    expect($('#board-empty').textContent).toBe('Chưa có số liệu phiên nào.');
    expect($('#board-count').textContent).toBe('');
    await open([boardItem()], '', 'Kết quả cho “vi”');
    tab('watch');
    expect($('#board-count').textContent).toBe('1 mã đang theo dõi');
    tab('active');
    expect($('#board-count').textContent).toBe('Kết quả cho “vi”');
});
