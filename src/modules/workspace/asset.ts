import type { AssetLevel, HorizonForecast } from '@core/api/types';
import type { MarketSnapshot } from '@core/api/market';
import {
    MAX_LIST_SYMBOLS,
    WATCHLISTS_KEY,
    browserStorage,
    defaultSymbols,
    loadWatchlists,
    saveWatchlists,
    withDefaultSymbols,
} from '../../terminal/workspace/watchlists';
import { DEFAULT_HORIZON } from '@core/api/target';
import type { BoardQuote } from '@core/api/board';
import { getData, toast } from './charts';
import { clientTranslations } from '@core/i18n';
import { focusRow, forecastSummaryHtml, reliabilityPanelHtml } from './probabilityView';
import { mountPriceChart } from './candles';
import { ASSET_CHART_KEY, readAssetChartState } from '../../terminal/assetChart';
import type { QuickId } from '../../terminal/indicators/quick';
import { watchRowsHtml } from './boardView';

const t = clientTranslations();

// Bảng dự báo (`ForecastBoard.astro`): chọn dòng bằng nút hoặc phím mũi tên lên/xuống, rồi vẽ
// lại ô tóm tắt và khung độ tin cậy từ chính dữ liệu đã nhúng. Không có bảng thì không làm gì.
const board = document.querySelector<HTMLElement>('#forecast-board[data-forecasts]');
if (board) {
    const forecasts = JSON.parse(board.dataset.forecasts!) as HorizonForecast[];
    const buttons = [...board.querySelectorAll<HTMLButtonElement>('button[data-horizon]')];
    const select = (button: HTMLButtonElement) => {
        for (const b of buttons) {
            b.setAttribute('aria-pressed', String(b === button));
            b.closest('tr')?.setAttribute('aria-selected', String(b === button));
        }
        const horizon = Number(button.dataset.horizon);
        const summary = document.querySelector('#forecast-summary');
        if (summary) summary.innerHTML = forecastSummaryHtml(t, forecasts, horizon);
        const reliability = document.querySelector('#reliability-body');
        const focus = focusRow(forecasts, horizon);
        if (reliability) reliability.innerHTML = focus ? reliabilityPanelHtml(t, focus) : '';
    };
    buttons.forEach((button, i) => {
        button.addEventListener('click', () => select(button));
        button.addEventListener('keydown', (event) => {
            const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            const next = buttons[(i + step + buttons.length) % buttons.length];
            next.focus();
            select(next);
        });
    });
}
const root = document.querySelector<HTMLElement>('#asset-workspace');
if (root) {
    const initial = JSON.parse(root.dataset.initial!) as {
        symbol: string;
        level: AssetLevel;
        ref: number | null;
        limits: BoardQuote['limits'];
    };
    // Biểu đồ chỉ được chạm qua `mountPriceChart` (ranh giới với engine) và `setState`.
    const body = root.querySelector<HTMLElement>('#candle-body');
    if (body) {
        const chart = mountPriceChart(body, {
            ...initial,
            locale: t.locale,
            initial: null,
            status: root.querySelector<HTMLElement>('#candle-status'),
        });
        let state = readAssetChartState(null);
        try {
            state = readAssetChartState(localStorage.getItem(ASSET_CHART_KEY));
        } catch {}
        // Nhóm nút một lựa chọn: bấm hay mũi tên trái/phải (vòng quanh) như nút chọn sàn.
        for (const group of root.querySelectorAll<HTMLElement>('[data-chart]')) {
            const key = group.dataset.chart as 'timeframe' | 'seriesType' | 'range';
            const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
            const select = (button: HTMLButtonElement) => {
                for (const b of buttons) b.setAttribute('aria-pressed', String(b === button));
                void chart.setState({ [key]: button.dataset.value });
            };
            buttons.forEach((button, i) => {
                button.setAttribute('aria-pressed', String(button.dataset.value === state[key]));
                button.addEventListener('click', () => select(button));
                button.addEventListener('keydown', (event) => {
                    const step =
                        event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
                    if (!step) return;
                    event.preventDefault();
                    const next = buttons[(i + step + buttons.length) % buttons.length];
                    next.focus();
                    select(next);
                });
            });
        }
        const boxes = [...root.querySelectorAll<HTMLInputElement>('input[data-quick]')];
        for (const box of boxes) {
            box.checked = state.quick.includes(box.dataset.quick as QuickId);
            box.addEventListener('change', () => {
                void chart.setState({
                    quick: boxes.filter((b) => b.checked).map((b) => b.dataset.quick as QuickId),
                });
            });
        }
    }
    let saved: readonly string[] = defaultSymbols(loadWatchlists(browserStorage()));
    const button = root.querySelector<HTMLButtonElement>('#asset-watch');
    const rows = root.querySelector<HTMLElement>('#watch-rows');
    let boardController: AbortController | undefined;
    // Bảng theo dõi: snapshot `symbols=` của danh sách lưu; rỗng thì một dòng hướng dẫn.
    async function loadBoard() {
        if (!rows) return;
        boardController?.abort();
        const current = new AbortController();
        boardController = current;
        if (!saved.length) {
            rows.innerHTML = watchRowsHtml(t, [], 0);
            return;
        }
        try {
            const snapshot = await getData<MarketSnapshot>(
                'snapshot',
                { symbols: saved.join(','), limit: '100', horizon: String(DEFAULT_HORIZON) },
                current.signal,
            );
            if (!current.signal.aborted)
                rows.innerHTML = watchRowsHtml(t, snapshot.items, saved.length);
        } catch (error) {
            if (current.signal.aborted) return;
            const cell = document.createElement('td');
            cell.colSpan = 8;
            cell.className = 'l mute';
            cell.textContent = error instanceof Error ? error.message : t('load.failedData');
            rows.replaceChildren(document.createElement('tr'));
            rows.firstElementChild!.append(cell);
        }
    }
    function update() {
        if (button) {
            const active = saved.includes(initial.symbol);
            button.textContent = active ? t('workspace.watching') : t('workspace.watch');
            button.setAttribute('aria-pressed', String(active));
        }
        void loadBoard();
    }
    update();
    button?.addEventListener('click', () => {
        const active = saved.includes(initial.symbol);
        if (!active && saved.length >= MAX_LIST_SYMBOLS) {
            toast(t('workspace.watchlistFull'));
            return;
        }
        saved = active ? saved.filter((s) => s !== initial.symbol) : [...saved, initial.symbol];
        // Đọc lại trước khi ghi để không đè thay đổi từ tab khác lên các danh mục còn lại.
        const storage = browserStorage();
        if (saveWatchlists(withDefaultSymbols(loadWatchlists(storage), saved), storage)) {
            toast(active ? t('workspace.watchRemoved') : t('workspace.watchAdded'));
        } else {
            toast(t('workspace.watchNotSaved'));
        }
        update();
        window.dispatchEvent(new Event('merix-watchlist'));
    });
    window.addEventListener('storage', (event) => {
        if (event.key === WATCHLISTS_KEY) {
            saved = defaultSymbols(loadWatchlists(browserStorage()));
            update();
        }
    });
}
