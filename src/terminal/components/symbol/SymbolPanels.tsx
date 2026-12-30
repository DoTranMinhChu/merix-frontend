/**
 * Các ngăn của mã đang xem trong thanh bên: dự báo kèm phiên gần đây, tin mới, cùng ngành. Nạp chậm.
 * Đổi mã thì số cũ mờ đi tới khi số mới về; hỏng thì một câu và nút thử lại.
 */
import { createEffect, createMemo, on, Show, type JSX } from 'solid-js';
import { PUBLIC_APP_NAME } from 'astro:env/client';
import type { MarketBoard } from '@core/api/marketBoard';
import { localePath, useTranslations, type Locale } from '@core/i18n';
import type { SymbolPage } from '../../workspace/storage';
import { createLoader, type SymbolAbout } from './overview';
import { loadErrorHtml } from './facts';
import { forecastHtml, newsHtml, peersHtml, sessionsHtml } from './panels';

export function SymbolPanels(props: {
    page: SymbolPage;
    about: SymbolAbout;
    locale: Locale;
    /** Điện thoại: phiên gần đây có thẻ riêng, tiêu đề đã nằm ở thẻ. */
    phone: boolean;
    onSymbol(symbol: string): void;
}): JSX.Element {
    const t = useTranslations(props.locale);
    const { about } = props;
    const page = () => props.page;
    const sector = createMemo(() =>
        page() === 'peers' ? (about.overview.current()?.sector ?? null) : null,
    );
    const peers = createLoader<MarketBoard>(sector, (code) => ({
        kind: 'board',
        sector: code,
        limit: '100',
    }));

    const ofOverview = (
        view: (o: NonNullable<ReturnType<typeof about.overview.data>>) => string,
    ) => {
        const error = about.overview.error();
        if (error !== undefined) return loadErrorHtml(t, error);
        const o = about.overview.data();
        return o ? view(o) : '';
    };
    const forecast = () => {
        const { forecast } = about;
        const error = forecast.error();
        return forecastHtml(t, error === undefined ? forecast.data() : undefined, error, {
            overview: about.overview.current(),
            stopped: about.stoppedOn(),
            market: about.marketDate(),
        });
    };
    const sessions = () => ofOverview((o) => sessionsHtml(t, o));
    const news = () => ofOverview((o) => newsHtml(t, o));
    const peerRows = () =>
        ofOverview((o) => {
            if (peers.error() !== undefined) return loadErrorHtml(t, peers.error()!);
            const board = peers.data();
            if (o.sector === null) return `<p class="empty">${t('symbol.noPeers')}</p>`;
            return board ? peersHtml(t, board, o.symbol, o.sector) : '';
        });
    const old = (busy: () => boolean) => ({ busy: busy() });

    let pane!: HTMLDivElement;
    createEffect(on([page, about.symbol], () => (pane.scrollTop = 0), { defer: true }));
    const onClick = (event: MouseEvent) => {
        const at = event.target as HTMLElement;
        if (at.closest('[data-retry]')) {
            about.reload();
            peers.reload();
            return;
        }
        const row = at.closest<HTMLElement>('tr[data-s]');
        // Mở thẻ mới (Ctrl, chuột giữa) là việc của liên kết.
        if (!row || event.ctrlKey || event.metaKey || event.shiftKey || event.button) return;
        event.preventDefault();
        props.onSymbol(row.dataset.s!);
    };
    const title = () => t(`symbol.${page()}`);
    return (
        <div class="symbol-panels">
            <div
                ref={pane}
                class="scroll-pane"
                data-main-pane
                role="region"
                tabindex="0"
                aria-label={title()}
                onClick={onClick}
            >
                <h2 classList={{ 'sr-only': props.phone }}>{title()}</h2>
                <Show when={page() === 'forecast'}>
                    <div classList={old(about.forecast.loading)} innerHTML={forecast()} />
                    <Show when={props.phone}>
                        <p>
                            <a
                                class="btn btn-secondary"
                                href={localePath(props.locale, '/methodology')}
                            >
                                {t('symbol.method', PUBLIC_APP_NAME)}
                            </a>
                        </p>
                    </Show>
                    <Show when={!props.phone}>
                        <h2>{t('symbol.sessions')}</h2>
                        <div classList={old(about.overview.loading)} innerHTML={sessions()} />
                    </Show>
                </Show>
                <Show when={page() === 'sessions'}>
                    <div classList={old(about.overview.loading)} innerHTML={sessions()} />
                </Show>
                <Show when={page() === 'news'}>
                    <div classList={old(about.overview.loading)} innerHTML={news()} />
                </Show>
                <Show when={page() === 'peers'}>
                    <div
                        classList={old(() => about.overview.loading() || peers.loading())}
                        innerHTML={peerRows()}
                    />
                </Show>
            </div>
            <p class="foot-note">{t('common.notAdvice')}</p>
        </div>
    );
}
