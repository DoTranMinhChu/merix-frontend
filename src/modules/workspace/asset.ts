import type { AssetLevel, HorizonForecast } from '@core/api/types';
import {
    readWatchlist,
    type MarketSeries,
    type MarketSnapshot,
    type PricePoint,
} from '@core/api/market';
import { DEFAULT_HORIZON } from '@core/api/target';
import type { BoardQuote } from '@core/api/board';
import { getData, toast } from './charts';
import { clientTranslations } from '@core/i18n';
import { focusRow, forecastSummaryHtml, reliabilityPanelHtml } from './probabilityView';
import { mountPriceChart, toChartBars } from './candles';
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
        prices: PricePoint[];
    };
    // Biểu đồ chỉ được chạm qua `mountPriceChart` / `toChartBars` (ranh giới để thay engine).
    const body = root.querySelector<HTMLElement>('#candle-body');
    const status = root.querySelector<HTMLElement>('#candle-status');
    const chart =
        body && initial.prices.length
            ? mountPriceChart(body, toChartBars(initial.prices), {
                  ref: initial.ref,
                  level: initial.level,
                  limits: initial.limits,
              })
            : null;
    let controller: AbortController | undefined;
    root.querySelectorAll<HTMLButtonElement>('[data-period]').forEach((button) =>
        button.addEventListener('click', async () => {
            if (!chart) return;
            controller?.abort();
            const current = new AbortController();
            controller = current;
            root.querySelectorAll('[data-period]').forEach((b) =>
                b.setAttribute('aria-pressed', String(b === button)),
            );
            if (status) status.textContent = t('load.priceShort');
            try {
                const series = await getData<MarketSeries>(
                    'series',
                    { symbol: initial.symbol, limit: button.dataset.period! },
                    current.signal,
                );
                if (current.signal.aborted) return;
                chart.update(toChartBars(series.prices));
                if (status) status.textContent = '';
            } catch (error) {
                if (current.signal.aborted) return;
                // Giữ nút đang bấm thì không được để biểu đồ cũ trông như khoảng mới.
                chart.update([]);
                if (status)
                    status.textContent =
                        error instanceof Error ? error.message : t('load.failedPrices');
            }
        }),
    );
    let saved: string[] = [];
    try {
        saved = readWatchlist(localStorage.getItem('merix-watchlist'));
    } catch {}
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
        if (!active && saved.length >= 100) {
            toast(t('workspace.watchlistFull'));
            return;
        }
        saved = active ? saved.filter((s) => s !== initial.symbol) : [...saved, initial.symbol];
        try {
            localStorage.setItem('merix-watchlist', JSON.stringify(saved));
            toast(active ? t('workspace.watchRemoved') : t('workspace.watchAdded'));
        } catch {
            toast(t('workspace.watchNotSaved'));
        }
        update();
        window.dispatchEvent(new Event('merix-watchlist'));
    });
    window.addEventListener('storage', (event) => {
        if (event.key === 'merix-watchlist') {
            saved = readWatchlist(event.newValue);
            update();
        }
    });
}
