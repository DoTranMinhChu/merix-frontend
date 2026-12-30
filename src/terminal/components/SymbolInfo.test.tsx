// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { PUBLIC_APP_NAME } from 'astro:env/client';
import type { MarketAsset } from '@core/api/market';
import { abstainLabel, type ForecastResponse, type HorizonForecast } from '@core/api/types';
import { errorMessage, useTranslations } from '@core/i18n';
import { forecastSummaryHtml } from '@modules/workspace/probabilityView';
import { SymbolInfo } from './SymbolInfo';

const t = useTranslations('vi');

const row = (patch: Partial<HorizonForecast> = {}): HorizonForecast => ({
    horizonSessions: 5,
    targetDefinition: 'LOG_RETURN_ABSOLUTE_TOTAL_RETURN',
    predictionStatus: 'ABSTAINED',
    validationStatus: 'NOT_VALIDATED',
    probabilityUp: null,
    probabilityNotUp: null,
    targetDate: null,
    targetDateProjected: false,
    abstainReason: 'CALIBRATION_DEGRADED',
    evidence: null,
    ...patch,
});
const response = (symbol: string, horizons: HorizonForecast[]): ForecastResponse =>
    ({
        asset: { symbol },
        asOf: '2026-12-19',
        dataThrough: '2026-12-19',
        modelVersion: 'm.1',
        validationStatus: 'NOT_VALIDATED',
        disclaimer: 'Research only.',
        horizons,
    }) as unknown as ForecastResponse;

interface Pending {
    symbol: string;
    signal: AbortSignal;
    resolve(body: unknown, status?: number): void;
}
let pending: Pending[];
beforeEach(() => {
    pending = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(
            (url: string, init: RequestInit) =>
                new Promise<Response>((resolve) => {
                    const q = new URL(url, 'http://x').searchParams;
                    // Danh sách ngành (tên ngành của mã): trả ngay.
                    if (q.get('kind') === 'snapshot') {
                        const items = [{ symbol: 'ICB9500', sector: '9500', name: 'Technology' }];
                        return resolve(new Response(JSON.stringify({ items })));
                    }
                    pending.push({
                        symbol: q.get('symbol')!,
                        signal: init.signal!,
                        resolve: (body, status = 200) =>
                            resolve(new Response(JSON.stringify(body), { status })),
                    });
                }),
        ),
    );
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

const settle = () => new Promise((r) => setTimeout(r, 0));
const summary = () => document.querySelector('.forecast-summary')!;
const FPT = {
    symbol: 'FPT',
    name: 'Công ty Cổ phần FPT',
    level: 'STOCK',
    exchange: 'HSX',
    sector: '9500',
    prices: [
        { date: '2026-12-18', open: 0, high: 0, low: 0, close: 46700, volume: 1 },
        { date: '2026-12-19', open: 0, high: 0, low: 0, close: 47050, volume: 8_274_500 },
    ],
} as unknown as MarketAsset;

describe('SymbolInfo', () => {
    it('holds the forecast invariants', async () => {
        render(() => <SymbolInfo symbol="FPT" quote={undefined} locale="vi" />);
        expect(screen.getByRole('heading', { name: t('forecast.heading', PUBLIC_APP_NAME) }));
        pending[0]!.resolve(response('FPT', [row()]));
        await settle();
        const text = document.querySelector('.symbol-forecast')!.textContent!;
        expect(text).not.toContain('50%');
        expect(text).not.toContain('0%');
        expect(text).toContain(abstainLabel(t, 'CALIBRATION_DEGRADED'));
        expect(text).toContain('Research only.');
        expect(screen.getByRole('heading', { name: t('reliability.heading') })).toBeTruthy();
    });

    it('renders the main-catalogue summary as is', async () => {
        const horizons = [
            row({
                predictionStatus: 'LIVE',
                abstainReason: null,
                probabilityUp: 0.62,
                probabilityNotUp: 0.38,
            }),
        ];
        render(() => <SymbolInfo symbol="FPT" quote={undefined} locale="vi" />);
        pending[0]!.resolve(response('FPT', horizons));
        await settle();
        expect(summary().innerHTML).toBe(forecastSummaryHtml(t, horizons, 5));
    });

    it('a response without horizons shows the empty state', async () => {
        render(() => <SymbolInfo symbol="FPT" quote={undefined} locale="vi" />);
        pending[0]!.resolve({ items: [] });
        await settle();
        expect(summary().textContent).toBe(t('probability.noResultForHorizon'));
        expect(screen.queryByRole('heading', { name: t('reliability.heading') })).toBeNull();
    });

    it('FORECAST_NOT_READY', async () => {
        render(() => <SymbolInfo symbol="FPT" quote={undefined} locale="vi" />);
        pending[0]!.resolve({ code: 'FORECAST_NOT_READY' }, 404);
        await settle();
        expect(summary().textContent).toBe(
            errorMessage(t, { code: 'FORECAST_NOT_READY' }, { symbol: 'FPT' }),
        );
        // Không có phản hồi thì vẫn có câu miễn trừ của catalog.
        expect(document.querySelector('.symbol-forecast')!.textContent).toContain(
            t('common.notAdvice'),
        );
        expect(screen.queryByRole('heading', { name: t('reliability.heading') })).toBeNull();
    });

    it('stale response ignored', async () => {
        const [symbol, setSymbol] = createSignal('FPT');
        render(() => <SymbolInfo symbol={symbol()} quote={undefined} locale="vi" />);
        setSymbol('HPG');
        expect(pending.map((p) => p.symbol)).toEqual(['FPT', 'HPG']);
        expect(pending[0]!.signal.aborted).toBe(true);
        const hpg = [row({ abstainReason: 'LOW_COVERAGE' })];
        pending[1]!.resolve(response('HPG', hpg));
        await settle();
        pending[0]!.resolve(response('FPT', [row()]));
        await settle();
        expect(summary().innerHTML).toBe(forecastSummaryHtml(t, hpg, 5));
    });

    it('shows the quote in thousands, the exchange, the sector and the asset link', async () => {
        render(() => <SymbolInfo symbol="FPT" quote={FPT} locale="en" />);
        await settle();
        const text = document.querySelector('.symbol-info')!.textContent!;
        expect(text).toContain('Technology');
        expect(text).toContain('47.05');
        expect(text).toContain('+0.35');
        expect(text).toContain('HOSE');
        expect(text).toContain('46.70');
        const link = screen.getByRole('link') as HTMLAnchorElement;
        expect(link.getAttribute('href')).toBe('/en/asset/FPT');
    });
});
