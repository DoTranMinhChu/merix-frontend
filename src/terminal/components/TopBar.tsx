/**
 * Thanh trên của terminal. Dựa trên broker_intelligence `components/TopBar.tsx` (`750b1eb`); đã
 * sửa: viết lại bằng Solid, chỉ phần 1b. Từ trái sang phải: nút mã (mở ô tìm mã), khung D/T/Th,
 * kiểu nến, chỉ báo nhanh của ô đang chọn, lưới, liên kết biểu đồ, cỡ giao diện, toàn màn hình.
 * Không gập vào "Thêm" như BI: thanh tràn thì cuộn ngang.
 */
import {
    createEffect,
    createResource,
    createSignal,
    For,
    onCleanup,
    Show,
    type JSX,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { DAILY_TIMEFRAMES } from '@merix/market';
import { useTranslations, type Locale } from '@core/i18n';
import { SERIES_TYPES } from '../assetChart';
import { symbolName } from '../data/symbols';
import { terminalT } from '../i18n';
import { QUICK_INDICATORS } from '../indicators/quick';
import type { WorkspaceActions } from '../state/workspace';
import { SYNC_AXES, UI_SCALES, type TerminalWorkspace } from '../workspace/storage';
import { Icon } from './icons';
import { LayoutPicker } from './LayoutPicker';
import { MenuButton } from './MenuButton';
import { SymbolSearch } from './SymbolSearch';

export interface TopBarProps {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
    /** Phần tử `.terminal`: thứ được đưa lên toàn màn hình. */
    root: HTMLElement;
}

const MARGIN = 8;
const POPOVER_WIDTH = 420;

export function TopBar(props: TopBarProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const index = () => props.ws.activeSlot;
    const slot = () => props.ws.slots[index()]!;
    const percent = (scale: number) => `${Math.round(scale * 100)}%`;

    // Tên mã trên nút; không lấy được thì nút chỉ hiện mã. Kết quả mang theo mã của nó: lúc mã
    // mới còn đang hỏi, tên của mã cũ không được hiện cạnh mã mới.
    const [named] = createResource(
        () => slot().symbol,
        async (symbol) => ({ symbol, name: await symbolName(symbol) }),
    );
    const name = () => (named.latest?.symbol === slot().symbol ? named.latest.name : '');

    // --- Ô tìm mã: đặt dưới nút mã, kẹp trong khung nhìn; bấm ra ngoài, đổi cỡ, cuộn thì đóng.
    let symbolButton: HTMLButtonElement | undefined;
    let popover: HTMLDivElement | undefined;
    const [search, setSearch] = createSignal<JSX.CSSProperties | null>(null);
    const closeSearch = (refocus: boolean) => {
        setSearch(null);
        if (refocus) symbolButton?.focus();
    };
    const openSearch = () => {
        const r = symbolButton!.getBoundingClientRect();
        const width = Math.min(POPOVER_WIDTH, window.innerWidth - 2 * MARGIN);
        const left = Math.max(MARGIN, Math.min(r.left, window.innerWidth - width - MARGIN));
        setSearch({ top: `${r.bottom + 2}px`, left: `${left}px`, width: `${width}px` });
    };
    createEffect(() => {
        if (search() === null) return;
        const onOutside = (event: Event) => {
            const target = event.target as Node;
            if (popover?.contains(target) || symbolButton?.contains(target)) return;
            closeSearch(false);
        };
        const onScroll = (event: Event) => {
            if (!popover?.contains(event.target as Node)) closeSearch(false);
        };
        const onResize = () => closeSearch(false);
        document.addEventListener('pointerdown', onOutside);
        document.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onResize);
        onCleanup(() => {
            document.removeEventListener('pointerdown', onOutside);
            document.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onResize);
        });
    });

    // --- Toàn màn hình: iPhone không có, và trình duyệt có thể tắt nó (`fullscreenEnabled`).
    const canFullscreen =
        document.fullscreenEnabled !== false && typeof props.root.requestFullscreen === 'function';
    const [fullscreen, setFullscreen] = createSignal(document.fullscreenElement === props.root);
    const onFullscreen = () => setFullscreen(document.fullscreenElement === props.root);
    document.addEventListener('fullscreenchange', onFullscreen);
    onCleanup(() => document.removeEventListener('fullscreenchange', onFullscreen));
    const toggleFullscreen = () => {
        const done =
            document.fullscreenElement === props.root
                ? document.exitFullscreen?.()
                : props.root.requestFullscreen();
        // Trình duyệt từ chối (không do người dùng bấm, bị chặn): nút giữ nguyên trạng thái.
        void done?.catch(() => {});
    };

    // Mũi tên trái/phải đi giữa các nút khung, vòng lại ở hai đầu.
    const onTimeframeKey = (event: KeyboardEvent) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        const buttons = [...(event.currentTarget as HTMLElement).querySelectorAll('button')];
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const step = event.key === 'ArrowRight' ? 1 : -1;
        event.preventDefault();
        buttons[(at + step + buttons.length) % buttons.length]?.focus();
    };

    return (
        <div class="top-bar" role="group" aria-label={tt('toolbar.bar')}>
            <button
                ref={(el) => (symbolButton = el)}
                type="button"
                class="symbol-select"
                aria-label={`${tt('search.symbol')}: ${slot().symbol}`}
                title={tt('search.symbol')}
                aria-haspopup="dialog"
                aria-expanded={search() !== null}
                onClick={() => {
                    if (search() === null) return openSearch();
                    closeSearch(false);
                }}
            >
                <Icon name="search" class="symbol-search-icon" />
                <span class="ticker">{slot().symbol}</span>
                <Show when={name()}>
                    <span class="symbol-name">{name()}</span>
                </Show>
            </button>

            <span class="top-bar-divider" aria-hidden="true" />
            <div
                class="segmented intervals"
                role="group"
                aria-label={t('chart.timeframes')}
                onKeyDown={onTimeframeKey}
            >
                <For each={DAILY_TIMEFRAMES}>
                    {(tf) => (
                        <button
                            type="button"
                            classList={{ active: slot().timeframe === tf }}
                            aria-pressed={slot().timeframe === tf}
                            aria-label={t(`chart.tfName.${tf}`)}
                            title={t(`chart.tfName.${tf}`)}
                            onClick={() => props.actions.setTimeframe(index(), tf)}
                        >
                            {t(`chart.tf.${tf}`)}
                        </button>
                    )}
                </For>
            </div>

            <span class="top-bar-divider" aria-hidden="true" />
            <MenuButton
                class="tb-button"
                label={t('chart.types')}
                menu={(close) => (
                    <For each={SERIES_TYPES}>
                        {(type) => (
                            <button
                                type="button"
                                role="menuitemradio"
                                class="flyout-item"
                                classList={{ active: slot().seriesType === type }}
                                aria-checked={slot().seriesType === type}
                                onClick={() => {
                                    props.actions.setSlot(index(), { seriesType: type });
                                    close();
                                }}
                            >
                                <Icon name={type} />
                                {t(`chart.type.${type}`)}
                            </button>
                        )}
                    </For>
                )}
            >
                <Icon name={slot().seriesType} size={18} />
            </MenuButton>

            <MenuButton
                class="tb-button with-text"
                label={t('chart.indicators')}
                menu={() => (
                    <For each={QUICK_INDICATORS}>
                        {(q) => {
                            const on = () => slot().quick.includes(q.id);
                            return (
                                <button
                                    type="button"
                                    role="menuitemcheckbox"
                                    class="flyout-item"
                                    aria-checked={on()}
                                    onClick={() => props.actions.toggleQuick(index(), q.id)}
                                >
                                    <span class="menu-check" aria-hidden="true">
                                        {on() ? '✓' : ''}
                                    </span>
                                    {q.id === 'volume' ? t('chart.volume') : q.short}
                                </button>
                            );
                        }}
                    </For>
                )}
            >
                <Icon name="fx" size={18} />
                <span class="tb-text">{t('chart.indicators')}</span>
            </MenuButton>

            <span class="top-bar-spacer" aria-hidden="true" />

            <MenuButton
                class="tb-button"
                label={tt('toolbar.layout')}
                align="right"
                menu={(close) => (
                    <LayoutPicker
                        layout={props.ws.layout}
                        locale={props.locale}
                        onPick={(layout) => {
                            props.actions.setLayout(layout);
                            close();
                        }}
                    />
                )}
            >
                <Icon name="layoutGrid" size={18} />
            </MenuButton>

            <MenuButton
                class="tb-button"
                label={tt('sync.title')}
                align="right"
                disabled={props.ws.layout === 'single'}
                menu={() => (
                    <For each={SYNC_AXES}>
                        {(axis) => (
                            <button
                                type="button"
                                role="menuitemcheckbox"
                                class="flyout-item"
                                aria-checked={props.ws.sync[axis]}
                                onClick={() => props.actions.setSync(axis, !props.ws.sync[axis])}
                            >
                                <span class="menu-check" aria-hidden="true">
                                    {props.ws.sync[axis] ? '✓' : ''}
                                </span>
                                {tt(`sync.${axis}`)}
                            </button>
                        )}
                    </For>
                )}
            >
                <Icon name="link" size={18} />
            </MenuButton>

            <MenuButton
                class="tb-button"
                label={tt('toolbar.uiScale')}
                align="right"
                menu={(close) => (
                    <For each={UI_SCALES}>
                        {(scale) => (
                            <button
                                type="button"
                                role="menuitemradio"
                                class="flyout-item"
                                classList={{ active: props.ws.uiScale === scale }}
                                aria-checked={props.ws.uiScale === scale}
                                onClick={() => {
                                    props.actions.setUiScale(scale);
                                    close();
                                }}
                            >
                                {percent(scale)}
                            </button>
                        )}
                    </For>
                )}
            >
                <span class="tb-text">{percent(props.ws.uiScale)}</span>
            </MenuButton>

            <Show when={canFullscreen}>
                <button
                    type="button"
                    class="tb-button"
                    aria-label={tt('toolbar.fullscreen')}
                    title={fullscreen() ? tt('toolbar.exitFullscreen') : tt('toolbar.fullscreen')}
                    aria-pressed={fullscreen()}
                    onClick={toggleFullscreen}
                >
                    <Icon name="fullscreen" size={18} />
                </button>
            </Show>

            <Show when={search()}>
                {(style) => (
                    <Portal
                        mount={(document.fullscreenElement as HTMLElement | null) ?? document.body}
                    >
                        <div
                            ref={(el) => (popover = el)}
                            class="symbol-popover"
                            role="dialog"
                            aria-label={tt('search.symbol')}
                            style={style()}
                            onKeyDown={(event) => {
                                if (event.key !== 'Escape') return;
                                event.stopPropagation();
                                closeSearch(true);
                            }}
                        >
                            <SymbolSearch
                                ws={props.ws}
                                actions={props.actions}
                                locale={props.locale}
                                onPick={(symbol) => {
                                    props.actions.setSymbol(index(), symbol);
                                    closeSearch(true);
                                }}
                                onClose={() => {
                                    closeSearch(true);
                                }}
                            />
                        </div>
                    </Portal>
                )}
            </Show>
        </div>
    );
}
