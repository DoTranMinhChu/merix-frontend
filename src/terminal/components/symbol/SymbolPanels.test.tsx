// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SymbolPage } from '../../workspace/storage';
import { STOCK } from './fixture';
import { CACHED_MS, createSymbolAbout, type SymbolAbout } from './overview';
import { SymbolPanels } from './SymbolPanels';

const BOARD = {
    sectors: [{ code: '9500', name: 'Công nghệ' }],
    items: [{ symbol: 'CMG', name: 'CMC', tone: 'UP', changePct: 1, monthPct: -2, valueVnd: 1e9 }],
};
let asked: URLSearchParams[];
let boardDown = false;
const boards = () => asked.filter((q) => q.get('kind') === 'board');

beforeEach(() => {
    asked = [];
    boardDown = false;
    vi.stubGlobal('fetch', async (url: string) => {
        const query = new URL(url, 'http://x').searchParams;
        asked.push(query);
        if (query.get('kind') === 'overview') return Response.json(STOCK);
        if (query.get('kind') === 'board' && !boardDown) return Response.json(BOARD);
        return Response.json({ code: 'BACKEND_UNREACHABLE' }, { status: 503 });
    });
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function setup(start: SymbolPage, over: { phone?: boolean; marketDate?: string } = {}) {
    const onSymbol = vi.fn();
    let about!: SymbolAbout;
    const [page, setPage] = createSignal(start);
    render(() => {
        about = createSymbolAbout(
            () => 'FPT',
            { overview: () => true, forecast: () => false },
            { overview: STOCK, forecast: null, marketDate: over.marketDate ?? '2026-12-30' },
        );
        return (
            <SymbolPanels
                page={page()}
                about={about}
                locale="vi"
                phone={over.phone ?? false}
                onSymbol={onSymbol}
            />
        );
    });
    return { about, onSymbol, setPage };
}
const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const pane = () => $('.scroll-pane');

describe('cùng ngành', () => {
    it('hỏi cả ngành, và nạp lại cùng lúc với số của mã', async () => {
        const { about } = setup('peers');
        await vi.waitFor(() => expect($('tr[data-s]')).toBeTruthy());
        expect(boards().map((q) => [q.get('sector'), q.get('limit')])).toEqual([['9500', '1000']]);
        about.reload();
        await vi.waitFor(() => expect(boards()).toHaveLength(2));
    });

    it('hỏng thì thử lại được; tiêu điểm ở lại trong ngăn', async () => {
        boardDown = true;
        setup('peers');
        await vi.waitFor(() => expect($('[data-retry]')).toBeTruthy());
        boardDown = false;
        $('[data-retry]').focus();
        fireEvent.click($('[data-retry]'));
        await vi.waitFor(() => expect($('tr[data-s]')).toBeTruthy());
        expect(document.activeElement).toBe(pane());
    });

    it('bấm thì mở tại chỗ; Ctrl, Shift và chuột giữa để cho liên kết', async () => {
        const { onSymbol } = setup('peers');
        await vi.waitFor(() => expect($('tr[data-s]')).toBeTruthy());
        const link = $('tr[data-s] a');
        // Chặn điều hướng thật sau khi ngăn đã xem sự kiện.
        const kept: boolean[] = [];
        const last = (event: Event) => {
            kept.push(!event.defaultPrevented);
            event.preventDefault();
        };
        document.addEventListener('click', last);
        fireEvent.click(link, { ctrlKey: true });
        fireEvent.click(link, { shiftKey: true });
        fireEvent.click(link, { button: 1 });
        expect(onSymbol).not.toHaveBeenCalled();
        fireEvent.click(link);
        document.removeEventListener('click', last);
        expect(kept).toEqual([true, true, true, false]);
        expect(onSymbol).toHaveBeenCalledWith('CMG');
    });
});

it('ngăn có id mà hàng thẻ của điện thoại trỏ tới, và nói đơn vị giá', () => {
    setup('forecast', { phone: true });
    expect($('#symbol-panel .foot-note').textContent).toMatch(/^Giá: nghìn đồng\. Thông tin/);
});

describe('tên và phiên', () => {
    it('một dòng ở đầu thẻ Dự báo của điện thoại, không ở thẻ khác hay màn rộng', () => {
        const { setPage } = setup('forecast', { phone: true });
        expect($('.who').textContent).toBe('Công ty Cổ phần FPT · Phiên 30/12/2026');
        setPage('sessions');
        expect($('.who')).toBeNull();
        cleanup();
        setup('forecast');
        expect($('.who')).toBeNull();
    });

    it('dãy số đã nói phiên thì dòng này chỉ còn tên', () => {
        setup('forecast', { phone: true, marketDate: '2026-12-31' });
        expect($('.who').textContent).toBe('Công ty Cổ phần FPT');
    });
});

describe('giá còn của phiên trước', () => {
    const overviews = () => asked.filter((q) => q.get('kind') === 'overview').length;

    it('hỏi lại một lần khi câu trả lời máy chủ đang giữ đã hết hạn', async () => {
        vi.useFakeTimers();
        const { about } = setup('sessions');
        await vi.advanceTimersByTimeAsync(CACHED_MS);
        expect(overviews()).toBe(0);
        about.setMarketDate('2026-12-31');
        await vi.advanceTimersByTimeAsync(CACHED_MS - 1);
        expect(overviews()).toBe(0);
        await vi.advanceTimersByTimeAsync(1);
        expect(overviews()).toBe(1);
        // Vẫn là phiên cũ: mã không giao dịch, không hỏi mãi.
        await vi.advanceTimersByTimeAsync(CACHED_MS * 5);
        expect(overviews()).toBe(1);
        // Phiên sau lại được hỏi.
        about.setMarketDate('2027-01-04');
        await vi.advanceTimersByTimeAsync(CACHED_MS);
        expect(overviews()).toBe(2);
    });
});
