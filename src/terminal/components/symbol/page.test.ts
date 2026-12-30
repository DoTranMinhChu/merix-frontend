// @vitest-environment happy-dom
import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SymbolOverview } from '@core/api/symbolOverview';
import { recentSymbols } from '@modules/workspace/searchBox';
import { createWatchlistStore } from '../../state/watchlists';
import { WATCHLISTS_KEY } from '../../workspace/watchlists';
import type { PageContext, PageView } from '../Terminal';
import { INDEX, STOCK } from './fixture';
import { createSymbolAbout } from './overview';
import { bindSymbolPage } from './page';

const VIEWS = ['chart', 'forecast', 'sessions', 'news', 'peers'];
let stop: () => void;

function setup() {
    document.body.innerHTML = `<div class="symbol-page"><h1></h1>
        <div class="facts" tabindex="-1"><div class="facts-row"></div><button class="watch"></button></div>
        <div class="symbol-tabs">${VIEWS.map((v) => `<button role="tab" data-view="${v}"></button>`).join('')}</div>
        <aside class="symbol-aside"></aside></div>`;
    const answers: Record<string, SymbolOverview> = { FPT: STOCK, VNINDEX: INDEX };
    vi.stubGlobal('fetch', async (url: string) => {
        const found = answers[new URL(url, 'http://x').searchParams.get('symbol')!];
        return found
            ? Response.json(found)
            : Response.json({ code: 'BACKEND_UNREACHABLE' }, { status: 503 });
    });
    return createRoot((dispose) => {
        stop = dispose;
        const [symbol, setSymbol] = createSignal('FPT');
        const [view, setView] = createSignal<PageView>('chart');
        const [ready, setReady] = createSignal(false);
        const push = vi.fn();
        const lists = createWatchlistStore(localStorage, 'vi');
        bindSymbolPage({
            about: createSymbolAbout(symbol, { overview: () => true, forecast: () => false }),
            mode: () => 'phone',
            view,
            open: setView,
            panelReady: ready,
            lists,
            notices: { push },
            loadHost: () => Promise.reject(new Error('unused')),
            indicators: () => [],
            locale: 'vi',
        } satisfies PageContext);
        return { setSymbol, setView, setReady, view, lists, answers };
    });
}
const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const tab = (view: string) => $(`[data-view="${view}"]`);
const settled = () => new Promise((r) => setTimeout(r));

beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
    });
});
afterEach(() => {
    stop();
    vi.unstubAllGlobals();
});

describe('trang mã theo ô đang chọn', () => {
    it('dãy số, tiêu đề, mã vừa xem; chỉ số thì không có tin và cùng ngành', async () => {
        const { setSymbol, setView } = setup();
        await settled();
        expect($('.facts-row').textContent).toContain('48.55');
        expect(document.title).toContain('FPT');
        expect(tab('peers').hidden).toBe(false);
        setView('peers');
        expect(tab('peers').getAttribute('aria-selected')).toBe('true');
        setSymbol('VNINDEX');
        expect($('.facts').classList.contains('busy')).toBe(true);
        await settled();
        expect($('h1').textContent).toBe('VN-Index, 1,574.46, +0.28%');
        expect($('.facts-row').textContent).not.toContain('48.55');
        expect([tab('news').hidden, tab('peers').hidden, $('.watch').hidden]).toEqual([
            true,
            true,
            true,
        ]);
        expect(tab('forecast').getAttribute('aria-selected')).toBe('true');
        expect(recentSymbols().slice(0, 2)).toEqual(['VNINDEX', 'FPT']);
    });

    it('tải hỏng: một câu và nút thử lại', async () => {
        const { setSymbol, answers } = setup();
        await settled();
        setSymbol('HPG');
        await settled();
        expect($('.facts').classList.contains('busy')).toBe(false);
        expect($('.facts-row').textContent).not.toContain('48.55');
        expect($('.facts-row [data-retry]').textContent).toBe('Thử lại');
        expect($('h1').textContent).toBe('HPG');
        // Nút biến mất cùng câu báo lỗi: tiêu điểm ở lại dãy số.
        answers.HPG = { ...STOCK, symbol: 'HPG' };
        $('.facts-row [data-retry]').focus();
        $('.facts-row [data-retry]').click();
        await settled();
        expect($('.facts-row').textContent).toContain('48.55');
        expect(document.activeElement).toBe($('.facts'));
    });

    it('nút sao đổi danh mục đang mở, và nêu tên nó khi có nhiều danh mục', async () => {
        const list = (id: string, name: string, symbols: string[]) => ({ id, name, symbols });
        localStorage.setItem(
            WATCHLISTS_KEY,
            JSON.stringify({
                version: 1,
                lists: [list('default', '', ['FPT']), list('w2', 'Hai', ['VCB'])],
                active: 1,
                columns: null,
            }),
        );
        const { lists } = setup();
        await settled();
        const symbols = () => lists.state.lists.map((each) => [...each.symbols]);
        // FPT chỉ nằm ở danh mục kia.
        expect($('.watch').getAttribute('aria-pressed')).toBe('false');
        expect($('.watch').title).toBe('Theo dõi FPT trong “Hai”');
        $('.watch').click();
        expect($('.watch').getAttribute('aria-pressed')).toBe('true');
        expect(symbols()).toEqual([['FPT'], ['VCB', 'FPT']]);
        $('.watch').click();
        expect(symbols()).toEqual([['FPT'], ['VCB']]);
        lists.actions.select(0);
        expect($('.watch').getAttribute('aria-pressed')).toBe('true');
        expect($('.watch').title).toBe('Theo dõi FPT trong “Danh mục của tôi”');
    });

    it('ngăn dựng sẵn chờ ngăn thật', async () => {
        const { setReady } = setup();
        await settled();
        expect($('.symbol-aside')).toBeTruthy();
        setReady(true);
        expect($('.symbol-aside')).toBeNull();
    });

    it('mũi tên đi giữa các thẻ', async () => {
        const { view } = setup();
        await settled();
        tab('chart').focus();
        tab('chart').dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
        );
        expect(view()).toBe('forecast');
        expect(document.activeElement).toBe(tab('forecast'));
    });
});
