// @vitest-environment happy-dom
/** Script của trang Thị trường: mã đang theo dõi ngoài 250 mã, tên danh mục, và phiên của hai bên. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslations } from '@core/i18n';
import type { BoardItem, MarketBoard } from '@core/api/marketBoard';
import { rowHtml } from './boardTable';
import { TABS } from './boardState';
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
async function open(items: BoardItem[] = [boardItem()], said = '', count = '') {
    const t = useTranslations('vi');
    document.body.innerHTML = `
        ${TABS.map((tab) => `<button data-tab="${tab}"></button>`).join('')}
        <select id="sector-select"><option value=""></option></select>
        <span id="board-count"${count && ' data-search="x"'}>${count}</span>
        <div id="board" tabindex="0">
            <p id="board-list" hidden></p>
            <p id="board-empty"${said ? '' : ' hidden'}>${said}</p>
            <table data-session="2026-12-30" data-foreign="2026-12-30" data-forecast="2026-12-30" data-stale-from="2026-12-31T02:00:00Z"><thead></thead><tbody>${items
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

describe('a page left open since before the publication', () => {
    const at = (time: string) => vi.setSystemTime(new Date(time));
    const tick = () => vi.advanceTimersByTimeAsync(300_000);
    const today = (over: Partial<MarketBoard>) => {
        answer = () => marketBoard(over);
    };
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    });
    afterEach(() => vi.useRealTimers());

    it('opened at 08:30: reloads once the forecast of today is out, and asks nothing before 08:40', async () => {
        at('2026-12-31T01:30:00Z');
        today({ forecastSession: '2026-12-30' });
        await open();
        await tick();
        expect(asked).toEqual([]);
        await tick();
        expect(asked).toHaveLength(1);
        expect(reload).not.toHaveBeenCalled();
        today({ forecastSession: '2026-12-31' });
        await tick();
        expect(asked).toHaveLength(2);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('nothing published by 09:00: reloads once to date the figures; coming back does not ask twice', async () => {
        at('2026-12-30T10:00:00Z');
        today({ forecastSession: '2026-12-30' });
        // Chỉ gọi người nghe của trang này: trang của các ca trước vẫn còn gắn vào `document`.
        const listen = vi.spyOn(document, 'addEventListener');
        await open();
        const heard = listen.mock.calls.find(([type]) => type === 'visibilitychange')![1];
        const back = async () => {
            (heard as () => void)();
            await vi.advanceTimersByTimeAsync(0);
        };
        at('2026-12-31T02:05:00Z');
        await back();
        expect(reload).toHaveBeenCalledOnce();
        await back();
        expect(asked).toHaveLength(1);
        // Trang tải lại đã ghi ngày của số cũ: còn hỏi, không tải lại nữa.
        $('table').dataset.old = '';
        at('2026-12-31T02:30:00Z');
        await back();
        expect(asked).toHaveLength(2);
        expect(reload).toHaveBeenCalledOnce();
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
