/**
 * Trang Thị trường ở trình duyệt: bảng giá (tìm kiếm, lọc ngành, tab Tất cả / Đang theo dõi, sao,
 * "Xem thêm" theo con trỏ, đồng bộ giữa các tab) và nút chọn sàn của top tăng/giảm.
 */
import { type MarketBreadth, type MarketSnapshot, type WorkspaceData } from '@core/api/market';
import {
    MAX_LIST_SYMBOLS,
    WATCHLISTS_KEY,
    browserStorage,
    defaultSymbols,
    loadWatchlists,
    saveWatchlists,
    withDefaultSymbols,
} from '../../terminal/workspace/watchlists';
import { getData, toast } from './charts';
import { boardRowsHtml } from './boardView';
import { moversHtml } from './moversView';
import { DEFAULT_HORIZON } from '@core/api/target';
import { clientTranslations } from '@core/i18n';

const t = clientTranslations();
const PAGE = '50';
const root = document.querySelector<HTMLElement>('#workspace-data');
if (root) {
    const data = JSON.parse(root.dataset.initial!) as WorkspaceData;
    const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
        document.querySelector<T>(selector)!;
    let items = data.stocks?.items ?? [],
        cursor = data.stocks?.nextCursor ?? null,
        filter =
            new URLSearchParams(location.search).get('view') === 'watchlist' ||
            location.hash === '#watchlist'
                ? 'watchlist'
                : 'all';
    let saved: readonly string[] = defaultSymbols(loadWatchlists(browserStorage()));
    let stockController: AbortController | undefined;
    let search = data.search,
        sector = data.sector,
        busy = false;
    function updateStars() {
        document.querySelectorAll<HTMLButtonElement>('[data-star]').forEach((button) => {
            const active = saved.includes(button.dataset.star!);
            button.textContent = active ? '★' : '☆';
            button.classList.toggle('saved', active);
            button.setAttribute('aria-pressed', String(active));
            button.setAttribute(
                'aria-label',
                active
                    ? t('table.unwatchAsset', button.dataset.star!)
                    : t('table.watchAsset', button.dataset.star!),
            );
        });
        document
            .querySelectorAll('[data-watch-count]')
            .forEach((el) => (el.textContent = String(saved.length)));
    }
    function renderRows() {
        $('#stocks-body').innerHTML = boardRowsHtml(
            t,
            items,
            filter === 'watchlist' && !saved.length
                ? t('workspace.watchlistEmpty')
                : t('workspace.noMatch'),
        );
        $('#results-count').textContent = t('home.showingAssets', items.length);
        $('#load-more').hidden = cursor === null;
        document.querySelectorAll<HTMLElement>('[data-filter]').forEach((b) => {
            b.setAttribute('aria-pressed', String(b.dataset.filter === filter));
        });
        updateStars();
    }
    async function loadStocks(append = false) {
        stockController?.abort();
        const controller = new AbortController();
        stockController = controller;
        busy = true;
        $('#stocks-section').setAttribute('aria-busy', 'true');
        $<HTMLButtonElement>('#load-more').disabled = true;
        $('#stocks-message').textContent = t('load.stocks');
        if (!append) {
            items = [];
            cursor = null;
        }
        try {
            if (filter === 'watchlist' && !saved.length) {
                renderRows();
                $('#stocks-message').textContent = t('workspace.savedOnDevice');
                return;
            }
            const params: Record<string, string> = {
                level: 'STOCK',
                limit: PAGE,
                horizon: String(DEFAULT_HORIZON),
            };
            if (search) params.search = search;
            if (sector) params.sector = sector;
            if (filter === 'watchlist') params.symbols = saved.join(',');
            if (append && cursor !== null) params.after = cursor;
            const result = await getData<MarketSnapshot>('snapshot', params, controller.signal);
            if (controller.signal.aborted) return;
            items = append
                ? [
                      ...items,
                      ...result.items.filter((a) => !items.some((i) => i.assetId === a.assetId)),
                  ]
                : result.items;
            cursor = result.nextCursor;
            renderRows();
            $('#stocks-message').textContent = search
                ? t('home.searchResultsFor', search)
                : filter === 'watchlist'
                  ? t('workspace.savedOnDevice')
                  : '';
        } catch (error) {
            if (controller.signal.aborted) return;
            $('#stocks-message').textContent =
                error instanceof Error ? error.message : t('load.failedData');
            if (!append) {
                $('#stocks-body').innerHTML =
                    `<tr><td colspan="10" class="l mute">${t('load.failedListHtml')}</td></tr>`;
            }
        } finally {
            if (!controller.signal.aborted) {
                busy = false;
                $('#stocks-section').setAttribute('aria-busy', 'false');
                $<HTMLButtonElement>('#load-more').disabled = false;
            }
        }
    }
    root.addEventListener('click', (event) => {
        const button = (event.target as Element).closest<HTMLButtonElement>('button');
        if (!button) return;
        if (button.dataset.star) {
            const symbol = button.dataset.star;
            const storage = browserStorage();
            // Trang về từ bfcache có thể đã lỡ sự kiện `storage` của terminal: đọc lại trước khi ghi.
            if (storage) saved = defaultSymbols(loadWatchlists(storage));
            const had = saved.includes(symbol);
            if (!had && saved.length >= MAX_LIST_SYMBOLS) {
                updateStars();
                toast(t('workspace.watchlistFull'));
                return;
            }
            saved = had ? saved.filter((s) => s !== symbol) : [...saved, symbol];
            const persisted = saveWatchlists(
                withDefaultSymbols(loadWatchlists(storage), saved),
                storage,
            );
            updateStars();
            window.dispatchEvent(new Event('merix-watchlist'));
            toast(
                persisted
                    ? had
                        ? t('workspace.watchlistRemoved', symbol)
                        : t('workspace.watchlistAdded', symbol)
                    : t('workspace.watchlistNotSaved'),
            );
            if (filter === 'watchlist') void loadStocks();
            return;
        }
        if (button.dataset.filter) {
            filter = button.dataset.filter;
            void loadStocks();
            return;
        }
        if (button.id === 'load-more' && !busy) void loadStocks(true);
        if (button.id === 'retry-stocks') void loadStocks();
    });
    $('#sector-filter').addEventListener('change', () => {
        sector = $<HTMLSelectElement>('#sector-filter').value;
        void loadStocks();
    });
    let timer: ReturnType<typeof setTimeout>;
    const input = $<HTMLInputElement>('#global-search');
    input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            search = input.value.trim();
            void loadStocks();
            $('#stocks-section').scrollIntoView({ block: 'nearest' });
        }, 300);
    });
    input.form?.addEventListener('submit', (event) => {
        event.preventDefault();
        clearTimeout(timer);
        search = input.value.trim();
        void loadStocks();
        $('#stocks-section').scrollIntoView({ block: 'start' });
    });
    window.addEventListener('storage', (event) => {
        if (event.key !== WATCHLISTS_KEY) return;
        saved = defaultSymbols(loadWatchlists(browserStorage()));
        updateStars();
        if (filter === 'watchlist') void loadStocks();
    });
    updateStars();
    if (filter === 'watchlist') void loadStocks();
}

// Nút chọn sàn của top tăng/giảm: một `tablist`, mũi tên trái/phải chuyển sàn như mọi tab.
const movers = document.querySelector<HTMLElement>('#movers-panel[data-breadth]');
if (movers) {
    const breadth = JSON.parse(movers.dataset.breadth!) as MarketBreadth;
    const body = movers.querySelector<HTMLElement>('#movers-body')!;
    const tabs = [...movers.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const select = (tab: HTMLButtonElement) => {
        for (const b of tabs) {
            b.setAttribute('aria-selected', String(b === tab));
            b.tabIndex = b === tab ? 0 : -1;
        }
        body.setAttribute('aria-labelledby', tab.id);
        body.innerHTML = moversHtml(t, breadth, tab.dataset.exchange!, movers.dataset.breadthError);
    };
    tabs.forEach((tab, i) => {
        tab.addEventListener('click', () => select(tab));
        tab.addEventListener('keydown', (event) => {
            const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            const next = tabs[(i + step + tabs.length) % tabs.length];
            next.focus();
            select(next);
        });
    });
}
