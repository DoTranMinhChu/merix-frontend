import type { ForecastResponse, HorizonForecast } from '@core/api/types';
import { readWatchlist, type MarketSeries } from '@core/api/market';
import { getData, renderChart, renderProbability, toast } from './charts';
import { DEFAULT_HORIZON } from '@core/api/target';
import { clientTranslations } from '@core/i18n';
import { focusRow, forecastSummaryHtml, reliabilityPanelHtml } from './probabilityView';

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
        forecast: ForecastResponse | null;
        series: MarketSeries | null;
    };
    let controller: AbortController | undefined;
    renderChart(initial.series);
    // Phai la DEFAULT_HORIZON, khong phai mot so viet tay: `Probability.astro` danh dau nut
    // `DEFAULT_HORIZON` la dang chon, nen mot hang khac o day lam nhan va con so noi hai ky han.
    renderProbability(initial.forecast, DEFAULT_HORIZON);
    root.querySelectorAll<HTMLButtonElement>('[data-horizon]').forEach((button) =>
        button.addEventListener('click', () => {
            root.querySelectorAll('[data-horizon]').forEach((b) => {
                b.classList.toggle('active', b === button);
                b.setAttribute('aria-pressed', String(b === button));
            });
            renderProbability(initial.forecast, Number(button.dataset.horizon));
        }),
    );
    root.querySelectorAll<HTMLButtonElement>('[data-period]').forEach((button) =>
        button.addEventListener('click', async () => {
            controller?.abort();
            const current = new AbortController();
            controller = current;
            root.querySelectorAll('[data-period]').forEach((b) => {
                b.classList.toggle('active', b === button);
                b.setAttribute('aria-pressed', String(b === button));
            });
            renderChart(null, t('load.priceShort'));
            try {
                const series = await getData<MarketSeries>(
                    'series',
                    { symbol: initial.symbol, limit: button.dataset.period! },
                    current.signal,
                );
                if (!current.signal.aborted) renderChart(series);
            } catch (error) {
                if (!current.signal.aborted)
                    renderChart(
                        null,
                        error instanceof Error ? error.message : t('load.failedPrices'),
                    );
            }
        }),
    );
    let saved: string[] = [];
    try {
        saved = readWatchlist(localStorage.getItem('merix-watchlist'));
    } catch {}
    const button = root.querySelector<HTMLButtonElement>('#asset-watch');
    function update() {
        if (button) {
            const active = saved.includes(initial.symbol);
            button.textContent = active ? t('workspace.watching') : t('workspace.watch');
            button.setAttribute('aria-pressed', String(active));
        }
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
