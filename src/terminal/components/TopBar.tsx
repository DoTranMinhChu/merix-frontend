/**
 * Thanh trên của terminal. Dựa trên broker_intelligence `components/TopBar.tsx` (`750b1eb`); đã
 * sửa: viết lại bằng Solid, chỉ phần 1b. Từ trái sang phải: nút mã (mở ô tìm mã), khung D/T/Th,
 * kiểu nến, chỉ báo nhanh của ô đang chọn, hoàn tác và làm lại hình vẽ, lưới, liên kết biểu đồ, cỡ giao diện, toàn màn hình.
 * Không gập vào "Thêm" như BI: thanh tràn thì cuộn ngang.
 *
 * Điện thoại (`phone`): chỉ còn nút mã, nhóm khung và nút chuyển biểu đồ (lưới hơn một ô); kiểu
 * nến, lưới, cỡ giao diện và toàn màn hình sang ngăn "Thêm", dùng lại các nút xuất ở đây.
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
import type { DrawingStore } from '../state/drawing';
import type { WorkspaceActions } from '../state/workspace';
import {
    SLOTS_PER_LAYOUT,
    SYNC_AXES,
    UI_SCALES,
    type TerminalWorkspace,
} from '../workspace/storage';
import { Icon } from './icons';
import { LayoutPicker } from './LayoutPicker';
import { MenuButton } from './MenuButton';
import { SlotSwitcher } from './SlotSwitcher';
import { SymbolSearch } from './SymbolSearch';

export interface TopBarProps {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
    /** Phần tử `.terminal`: thứ được đưa lên toàn màn hình. */
    root: HTMLElement;
    /** Bố cục điện thoại: thanh rút gọn. */
    phone?: boolean;
    /** Store vẽ: hoàn tác, làm lại của ô đang chọn (điện thoại có trong bảng công cụ vẽ). */
    drawing?: DrawingStore;
}

/** Các nút dùng cả trên thanh trên lẫn trong ngăn "Thêm" (`labelled`: kèm tên và giá trị). */
interface ToolProps {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
    labelled?: boolean;
}

const MARGIN = 8;
const POPOVER_WIDTH = 420;
const percent = (scale: number) => `${Math.round(scale * 100)}%`;
const toolClass = (labelled?: boolean) => (labelled ? 'phone-more-item' : 'tb-button');

/** Tên và giá trị hiện tại của một mục trong ngăn "Thêm". */
function ItemText(props: { show?: boolean; label: string; value?: string }): JSX.Element {
    return (
        <Show when={props.show}>
            <span class="phone-more-label">{props.label}</span>
            <Show when={props.value}>
                <span class="phone-more-value">{props.value}</span>
            </Show>
        </Show>
    );
}

export function SeriesTypeMenu(props: ToolProps): JSX.Element {
    const t = useTranslations(props.locale);
    const index = () => props.ws.activeSlot;
    const type = () => props.ws.slots[index()]!.seriesType;
    return (
        <MenuButton
            class={toolClass(props.labelled)}
            label={t('chart.types')}
            menu={(close) => (
                <For each={SERIES_TYPES}>
                    {(item) => (
                        <button
                            type="button"
                            role="menuitemradio"
                            class="flyout-item"
                            classList={{ active: type() === item }}
                            aria-checked={type() === item}
                            onClick={() => {
                                props.actions.setSlot(index(), { seriesType: item });
                                close();
                            }}
                        >
                            <Icon name={item} />
                            {t(`chart.type.${item}`)}
                        </button>
                    )}
                </For>
            )}
        >
            <Icon name={type()} size={18} />
            <ItemText
                show={props.labelled}
                label={t('chart.types')}
                value={t(`chart.type.${type()}`)}
            />
        </MenuButton>
    );
}

export function LayoutMenu(props: ToolProps): JSX.Element {
    const tt = terminalT(props.locale);
    return (
        <MenuButton
            class={toolClass(props.labelled)}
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
            <ItemText
                show={props.labelled}
                label={tt('toolbar.layout')}
                value={tt(`layout.${props.ws.layout}`)}
            />
        </MenuButton>
    );
}

export function UiScaleMenu(props: ToolProps): JSX.Element {
    const tt = terminalT(props.locale);
    return (
        <MenuButton
            class={toolClass(props.labelled)}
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
            <Show
                when={props.labelled}
                fallback={<span class="tb-text">{percent(props.ws.uiScale)}</span>}
            >
                <ItemText show label={tt('toolbar.uiScale')} value={percent(props.ws.uiScale)} />
            </Show>
        </MenuButton>
    );
}

/** Toàn màn hình: iPhone không có, và trình duyệt có thể tắt nó (`fullscreenEnabled`). */
export function FullscreenButton(props: {
    root: HTMLElement;
    locale: Locale;
    labelled?: boolean;
}): JSX.Element {
    const tt = terminalT(props.locale);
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
    const title = () => (fullscreen() ? tt('toolbar.exitFullscreen') : tt('toolbar.fullscreen'));
    return (
        <Show when={canFullscreen}>
            <button
                type="button"
                class={toolClass(props.labelled)}
                aria-label={tt('toolbar.fullscreen')}
                title={title()}
                aria-pressed={fullscreen()}
                onClick={toggleFullscreen}
            >
                <Icon name="fullscreen" size={18} />
                <ItemText show={props.labelled} label={title()} />
            </button>
        </Show>
    );
}

export function TopBar(props: TopBarProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const index = () => props.ws.activeSlot;
    const slot = () => props.ws.slots[index()]!;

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
    let openWidth = 0;
    const closeSearch = (refocus: boolean) => {
        setSearch(null);
        if (refocus) symbolButton?.focus();
    };
    const openSearch = () => {
        const r = symbolButton!.getBoundingClientRect();
        openWidth = window.innerWidth;
        const width = Math.min(POPOVER_WIDTH, openWidth - 2 * MARGIN);
        const left = Math.max(MARGIN, Math.min(r.left, openWidth - width - MARGIN));
        setSearch({ top: `${r.bottom + 2}px`, left: `${left}px`, width: `${width}px` });
    };
    // Bàn phím ảo của điện thoại mở ra làm khung nhìn thấp đi (và có thể cuộn trang): lúc đang
    // gõ trong ô tìm thì bỏ qua lần đổi cỡ chỉ đổi chiều cao và lần cuộn của cả trang.
    const typing = () => popover?.contains(document.activeElement) === true;
    createEffect(() => {
        if (search() === null) return;
        const onOutside = (event: Event) => {
            const target = event.target as Node;
            if (popover?.contains(target) || symbolButton?.contains(target)) return;
            closeSearch(false);
        };
        const onScroll = (event: Event) => {
            const target = event.target as Node;
            if (popover?.contains(target) || (target === document && typing())) return;
            closeSearch(false);
        };
        const onResize = () => {
            if (window.innerWidth === openWidth && typing()) return;
            closeSearch(false);
        };
        document.addEventListener('pointerdown', onOutside);
        document.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onResize);
        onCleanup(() => {
            document.removeEventListener('pointerdown', onOutside);
            document.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onResize);
        });
    });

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

            <Show
                when={!props.phone}
                fallback={
                    <>
                        <span class="top-bar-spacer" aria-hidden="true" />
                        <Show when={SLOTS_PER_LAYOUT[props.ws.layout] > 1}>
                            <SlotSwitcher
                                active={index()}
                                count={SLOTS_PER_LAYOUT[props.ws.layout]}
                                symbols={props.ws.slots.map((s) => s.symbol)}
                                onSelect={(i) => props.actions.focusSlot(i)}
                                t={tt}
                            />
                        </Show>
                    </>
                }
            >
                <span class="top-bar-divider" aria-hidden="true" />
                <SeriesTypeMenu ws={props.ws} actions={props.actions} locale={props.locale} />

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

                <Show when={props.drawing}>
                    {(drawing) => (
                        <>
                            <span class="top-bar-divider" aria-hidden="true" />
                            <button
                                type="button"
                                class="tb-button"
                                title={tt('tool.undo')}
                                aria-label={tt('tool.undo')}
                                disabled={
                                    !drawing().view.canUndo || drawing().view.docState !== 'ready'
                                }
                                onClick={() => drawing().actions.undo()}
                            >
                                <Icon name="undo" size={18} />
                            </button>
                            <button
                                type="button"
                                class="tb-button"
                                title={tt('tool.redo')}
                                aria-label={tt('tool.redo')}
                                disabled={
                                    !drawing().view.canRedo || drawing().view.docState !== 'ready'
                                }
                                onClick={() => drawing().actions.redo()}
                            >
                                <Icon name="redo" size={18} />
                            </button>
                        </>
                    )}
                </Show>

                <span class="top-bar-spacer" aria-hidden="true" />

                <LayoutMenu ws={props.ws} actions={props.actions} locale={props.locale} />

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
                                    onClick={() =>
                                        props.actions.setSync(axis, !props.ws.sync[axis])
                                    }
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

                <UiScaleMenu ws={props.ws} actions={props.actions} locale={props.locale} />
                <FullscreenButton root={props.root} locale={props.locale} />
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
                                // `defaultPrevented`: ngăn "Thêm" và ngăn kéo bên dưới không đóng theo.
                                event.preventDefault();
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
