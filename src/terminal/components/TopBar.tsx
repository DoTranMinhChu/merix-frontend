/**
 * Thanh trên của terminal. Dựa trên broker_intelligence `components/TopBar.tsx` (`750b1eb`); đã
 * sửa: viết lại bằng Solid, chỉ phần 1b. Từ trái sang phải: nút mã (mở ô tìm mã), khung D/T/Th,
 * kiểu nến, nút mở trình duyệt chỉ báo, so sánh, mẫu, phát lại, hoàn tác và làm lại hình vẽ, lưới,
 * liên kết biểu đồ, cỡ giao diện, toàn màn hình, nút "Thêm". Không cuộn ngang: nút không vừa thì
 * gập vào "Thêm" theo `PRIORITY` (`top-bar-fit.ts`); mã, khung và "Thêm" luôn hiện.
 *
 * Điện thoại (`phone`): chỉ còn nút mã, nhóm khung và nút chuyển biểu đồ (lưới hơn một ô); các nút
 * còn lại sang ngăn "Thêm", dùng lại các nút xuất ở đây.
 */
import {
    createEffect,
    createResource,
    createSignal,
    For,
    lazy,
    on,
    onCleanup,
    Show,
    type JSX,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { DAILY_TIMEFRAMES, isDailyTimeframe } from '@merix/market';
import { exchangeLabel } from '@core/api/board';
import { useTranslations, type Locale } from '@core/i18n';
import { SERIES_TYPES } from '../assetChart';
import { symbolName } from '../data/symbols';
import { terminalT, type TerminalKey, type TerminalT } from '../i18n';
import type { DrawingStore } from '../state/drawing';
import type { NoticeStore } from '../state/notices';
import type { WorkspaceActions } from '../state/workspace';
import {
    CHART_DATA_TYPES,
    SLOTS_PER_LAYOUT,
    SYNC_AXES,
    UI_SCALES,
    type ChartDataType,
    type TerminalWorkspace,
} from '../workspace/storage';
import { focusBack } from './dialogFocus';
import { Icon, type IconName } from './icons';
import { formatTimeframe, IntervalEntry } from './IntervalEntry';
import { LazyMenu, LazyPanel, OnArrive } from './LazyPanel';
import { MenuButton, MenuSeparator, useInMenu } from './MenuButton';
import { SlotSwitcher } from './SlotSwitcher';
import { SymbolSearch } from './SymbolSearch';
import { planBar } from './top-bar-fit';

/** Nút nhường chỗ khi thanh hẹp, ưu tiên giảm dần: cuối danh sách gập trước. */
const PRIORITY = [
    'indicators',
    'chartType',
    'undo',
    'redo',
    'compare',
    'templates',
    'replay',
    'layout',
    'sync',
    'fullscreen',
] as const;
type ToolId = (typeof PRIORITY)[number];

/** Icon và tên của mỗi việc, chung cho thanh trên, menu "Thêm" và ngăn "Thêm" của điện thoại. */
const ACTIONS = {
    compare: ['compare', 'compare.add'],
    replay: ['replay', 'replay.button'],
    commandPalette: ['search', 'shortcuts.commandPalette'],
    screenshot: ['camera', 'toolbar.screenshot'],
    copyImage: ['copy', 'toolbar.copyImage'],
    shareLink: ['share', 'toolbar.shareLink'],
    exportCsv: ['download', 'toolbar.exportCsv'],
    dataWindow: ['list', 'panel.dataWindow'],
    formulaEditor: ['pencil', 'toolbar.formulaEditor'],
    scan: ['filter', 'panel.tab.scan'],
    tester: ['tester', 'panel.tab.tester'],
    alerts: ['alarm', 'widget.alerts'],
    chartSettings: ['settings', 'settings.chartTitle'],
    shortcuts: ['info', 'shortcuts.title'],
} as const satisfies Record<string, readonly [IconName, TerminalKey]>;
export function barAction(
    id: keyof typeof ACTIONS,
    tt: TerminalT,
): { icon: IconName; label: string } {
    const [icon, key] = ACTIONS[id];
    return { icon, label: tt(key) };
}

/** Các việc luôn nằm trong "Thêm", một thứ tự cho menu máy tính và ngăn điện thoại. */
export const MORE_ACTIONS = [
    'commandPalette',
    'screenshot',
    'copyImage',
    'shareLink',
    'exportCsv',
    'dataWindow',
    'formulaEditor',
    'scan',
    'tester',
    'alerts',
    'chartSettings',
    'shortcuts',
] as const satisfies readonly (keyof typeof ACTIONS)[];
export type MoreAction = (typeof MORE_ACTIONS)[number];
/** Màn rộng đã có nút cho hai việc này: "Lọc mã" ở thanh đầu trang, "Cảnh báo" ở cột phải. */
const elsewhere = (id: MoreAction) => id === 'scan' || id === 'alerts';

/** Các mục luôn nằm trong "Thêm" (trừ chia sẻ liên kết, đi qua `onShare`). */
export interface BarTools {
    /** Phím đang gán cho bảng lệnh, ghi cạnh mục. */
    paletteKey: string;
    commandPalette(): void;
    screenshot(): void;
    copyImage(): void;
    exportCsv(): void;
    dataWindow(): void;
    formulaEditor(): void;
    scan(): void;
    tester(): void;
    alerts(): void;
    chartSettings(): void;
    shortcuts(): void;
}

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
    /** Mở trình duyệt chỉ báo cho ô đang chọn; không có thì không có nút "Chỉ báo". */
    onIndicators?(opener: HTMLButtonElement): void;
    /** Mẫu biểu đồ; không có thì không có nút. */
    templates?: { storage: Storage | null; notices: Pick<NoticeStore, 'push'> };
    /** Sao chép liên kết tới biểu đồ đang xem; không có thì không có nút. */
    onShare?(opener: HTMLButtonElement): void;
    /** Phát lại ô đang chọn; không có thì không có nút. */
    onReplay?(): void;
    /** Ô đang chọn có nến để phát lại; không thì nút tắt. */
    replayReady?: boolean;
    /** Các mục cố định của "Thêm"; không có thì "Thêm" chỉ chứa nút gập và liên kết. */
    tools?: BarTools;
    /** Nhận cách mở ô tìm mã và ô nhập khung từ ngoài (phím tắt, gõ trên biểu đồ). */
    onPopoverApi?(api: PopoverApi): void;
}

export interface PopoverApi {
    openSearch(initial: string): void;
    openInterval(initial: string): void;
    /** Ô tìm mã ở chế độ so sánh cho ô đang chọn; đóng thì tiêu điểm về `from` nếu có. */
    openCompare(from?: HTMLElement): void;
}

/** Các nút dùng cả trên thanh trên lẫn trong ngăn "Thêm" (`labelled`: kèm tên và giá trị). */
interface ToolProps {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
    labelled?: boolean;
    /** Báo chunk nạp chậm của nút không tải được (`panel.loadFailed`). */
    notices?: Pick<NoticeStore, 'push'>;
}

// Nút "Mẫu biểu đồ" và kho mẫu: chunk riêng, tải ngay sau khung đầu (ngân sách tải của `/chart`).
const ChartTemplateMenu = lazy(() =>
    import('./ChartTemplateMenu').then((m) => ({ default: m.ChartTemplateMenu })),
);
// Các ô lưới của menu "Lưới biểu đồ": nạp sẵn khi nút dựng, nên lần mở đầu thường dựng đồng bộ.
const LayoutPicker = lazy(() =>
    import('./LayoutPicker').then((m) => ({ default: m.LayoutPicker })),
);
// Ô tham số của kiểu biến đổi: tải lần đầu menu kiểu biểu đồ mở với một kiểu như thế.
const ChartTypeFields = lazy(() =>
    import('./ChartTypeFields').then((m) => ({ default: m.ChartTypeFields })),
);
/** Nội dung menu tới sau khi menu đã mở: tiêu điểm vào mục đầu như `MenuButton` làm lúc mở. */
const focusFirstItem = (here: HTMLElement) => {
    const menu = here.closest('[role="menu"]');
    if (!menu?.contains(document.activeElement))
        menu?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
};

const MARGIN = 8;
const POPOVER_WIDTH = 420;
const INTERVAL_WIDTH = 280;
const percent = (scale: number) => `${Math.round(scale * 100)}%`;
/** Dáng nút theo chỗ đứng: thanh trên, ngăn "Thêm" của điện thoại, hay menu "Thêm". */
function useToolClass(labelled?: boolean): string {
    const inMenu = useInMenu();
    return !labelled ? 'tb-button' : inMenu ? 'flyout-item' : 'phone-more-item';
}

/** Nút bấm một việc, dùng cả trên thanh, trong menu "Thêm" lẫn ngăn "Thêm". */
export function ActionButton(props: {
    icon: IconName;
    label: string;
    labelled?: boolean;
    /** Trên thanh cũng hiện chữ. */
    text?: boolean;
    value?: string;
    disabled?: boolean;
    popup?: boolean;
    expanded?: boolean;
    ref?: (el: HTMLButtonElement) => void;
    onRun(el: HTMLButtonElement): void;
}): JSX.Element {
    const inMenu = useInMenu();
    const cls = useToolClass(props.labelled);
    return (
        <button
            ref={(el) => props.ref?.(el)}
            type="button"
            role={inMenu ? 'menuitem' : undefined}
            class={cls}
            classList={{ 'with-text': !props.labelled && props.text }}
            title={props.labelled ? undefined : props.label}
            aria-label={props.labelled || props.text ? undefined : props.label}
            aria-haspopup={props.popup ? 'dialog' : undefined}
            aria-expanded={props.expanded}
            disabled={props.disabled}
            onClick={(e) => props.onRun(e.currentTarget)}
        >
            <Icon name={props.icon} size={18} />
            <ItemText show={props.labelled} label={props.label} value={props.value} />
            <Show when={!props.labelled && props.text}>
                <span class="tb-text">{props.label}</span>
            </Show>
        </button>
    );
}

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

/** Icon của từng kiểu dữ liệu, như BI: Kagi là một đường, P&F và Line Break mượn hình Renko. */
const DATA_ICONS: Readonly<Record<ChartDataType, IconName>> = {
    regular: 'candlestick',
    heikinAshi: 'heikinAshi',
    renko: 'renko',
    kagi: 'line',
    pointAndFigure: 'renko',
    lineBreak: 'renko',
};
/** Kiểu có hộp, mức đảo chiều hay số đường: chọn xong menu vẫn mở để đặt ngay (như BI). */
const PARAMETERIZED: ReadonlySet<ChartDataType> = new Set([
    'renko',
    'kagi',
    'pointAndFigure',
    'lineBreak',
]);
export function SeriesTypeMenu(props: ToolProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const index = () => props.ws.activeSlot;
    const type = () => props.ws.slots[index()]!.seriesType;
    const dataType = () => props.ws.slots[index()]!.chartType;
    return (
        <MenuButton
            class={useToolClass(props.labelled)}
            label={t('chart.types')}
            menu={(close, place) => (
                <>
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
                    <MenuSeparator />
                    <div role="group" aria-label={tt('toolbar.dataType')}>
                        <For each={CHART_DATA_TYPES}>
                            {(item) => (
                                <button
                                    type="button"
                                    role="menuitemradio"
                                    class="flyout-item"
                                    classList={{ active: dataType() === item }}
                                    aria-checked={dataType() === item}
                                    onClick={() => {
                                        props.actions.setSlot(index(), { chartType: item });
                                        if (!PARAMETERIZED.has(item)) close();
                                    }}
                                >
                                    <Icon name={DATA_ICONS[item]} />
                                    {tt(`dataType.${item}`)}
                                </button>
                            )}
                        </For>
                    </div>
                    <Show when={dataType() !== 'regular'}>
                        <LazyPanel onFail={close} notices={props.notices}>
                            <ChartTypeFields {...props} />
                            <OnArrive run={place} />
                        </LazyPanel>
                    </Show>
                </>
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
    // Tải hỏng thì lần mở tải lại; vẫn hỏng thì menu đóng kèm thông báo.
    LayoutPicker.preload().catch(() => {});
    return (
        <MenuButton
            class={useToolClass(props.labelled)}
            label={tt('toolbar.layout')}
            align="right"
            menu={(close, place) => (
                <LazyPanel onFail={close} notices={props.notices}>
                    <LayoutPicker
                        layout={props.ws.layout}
                        locale={props.locale}
                        onPick={(layout) => {
                            props.actions.setLayout(layout);
                            close();
                        }}
                    />
                    <OnArrive
                        run={(here) => {
                            // Chỗ lúc mở đo theo menu rỗng: đo lại với cỡ thật, kẻo tràn mép.
                            place();
                            focusFirstItem(here);
                        }}
                    />
                </LazyPanel>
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
            class={useToolClass(props.labelled)}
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
            <Icon name="textSize" size={18} />
            <ItemText show label={tt('toolbar.uiScale')} value={percent(props.ws.uiScale)} />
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
    const inMenu = useInMenu();
    const cls = useToolClass(props.labelled);
    return (
        <Show when={canFullscreen}>
            <button
                type="button"
                // Trong menu là mục bật tắt như "Liên kết biểu đồ": tên giữ nguyên, ✓ khi bật.
                role={inMenu ? 'menuitemcheckbox' : undefined}
                class={cls}
                aria-label={tt('toolbar.fullscreen')}
                title={title()}
                aria-checked={inMenu ? fullscreen() : undefined}
                aria-pressed={inMenu ? undefined : fullscreen()}
                onClick={toggleFullscreen}
            >
                <Icon name="fullscreen" size={18} />
                <ItemText
                    show={props.labelled}
                    label={inMenu ? tt('toolbar.fullscreen') : title()}
                    value={inMenu && fullscreen() ? '✓' : undefined}
                />
            </button>
        </Show>
    );
}

function SyncMenu(props: ToolProps): JSX.Element {
    const tt = terminalT(props.locale);
    return (
        <MenuButton
            class={useToolClass(props.labelled)}
            label={tt('sync.title')}
            align="right"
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
            <ItemText show={props.labelled} label={tt('sync.title')} />
        </MenuButton>
    );
}

/** Nút "Mẫu biểu đồ" (nạp chậm) của thanh trên, menu "Thêm" và ngăn "Thêm". */
export function TemplatesControl(
    props: ToolProps & { storage: Storage | null; notices: Pick<NoticeStore, 'push'> },
): JSX.Element {
    const tt = terminalT(props.locale);
    const cls = useToolClass(props.labelled);
    const face = () => (
        <>
            <Icon name="template" size={18} />
            <ItemText show={props.labelled} label={tt('template.menu')} />
        </>
    );
    return (
        <LazyMenu class={cls} label={tt('template.menu')} face={face()} notices={props.notices}>
            <ChartTemplateMenu
                ws={props.ws}
                actions={props.actions}
                locale={props.locale}
                storage={props.storage}
                notices={props.notices}
                class={cls}
                face={face()}
            />
        </LazyMenu>
    );
}

export function TopBar(props: TopBarProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const index = () => props.ws.activeSlot;
    const slot = () => props.ws.slots[index()]!;

    // Tên và sàn của mã trên nút; không lấy được thì nút chỉ hiện mã. Kết quả mang theo mã của nó: lúc mã
    // mới còn đang hỏi, tên của mã cũ không được hiện cạnh mã mới.
    const [named] = createResource(() => slot().symbol, symbolName);
    const known = () => (named.latest?.symbol === slot().symbol ? named.latest : undefined);

    // --- Gập nút vào "Thêm": đo từng nút rồi `planBar`. Nút đã gập vẫn dàn trang (ẩn, ngoài
    // dòng) nên bề rộng luôn biết được và thanh rộng ra là nó về.
    let bar: HTMLDivElement | undefined;
    let moreButton: HTMLButtonElement | undefined;
    const items = new Map<ToolId, HTMLElement>();
    const present = (id: ToolId) =>
        id === 'indicators'
            ? props.onIndicators !== undefined
            : id === 'undo' || id === 'redo'
              ? props.drawing !== undefined
              : id === 'templates'
                ? props.templates !== undefined
                : id === 'replay'
                  ? props.onReplay !== undefined
                  : id === 'sync'
                    ? props.ws.layout !== 'single'
                    : true;
    const order = () => PRIORITY.filter(present);
    const [folded, setFolded] = createSignal<readonly ToolId[]>([], {
        equals: (a, b) => a.join() === b.join(),
    });
    const isFolded = (id: ToolId) => folded().includes(id);
    const measure = () => {
        // Chưa dàn trang (tab ẩn, DOM của test): chưa có gì để gập.
        if (!bar || bar.clientWidth === 0) return;
        const px = (value: string) => Number.parseFloat(value) || 0;
        const style = getComputedStyle(bar);
        const gap = px(style.columnGap);
        const width = (el: Element) => el.getBoundingClientRect().width;
        // Phần cố định: đệm, mọi con không gập được (khoảng đệm co giãn chỉ tính tối thiểu 8px)
        // và 2px làm tròn.
        let fixed = px(style.paddingLeft) + px(style.paddingRight) + 2;
        for (const el of bar.children) {
            if (el.classList.contains('tb-item')) continue;
            if (el.classList.contains('top-bar-spacer')) fixed += 8 + gap;
            else {
                const own = getComputedStyle(el);
                fixed += width(el) + px(own.marginLeft) + px(own.marginRight) + gap;
            }
        }
        // Đang gõ tên mẫu: mục mẫu nở ra, tính nó vào phần cố định để không gập chính ô đang gõ;
        // các nút khác nhường chỗ, "Thêm" vẫn thấy.
        const naming = bar.querySelector('.top-bar-name') ? 'templates' : null;
        if (naming) fixed += width(items.get(naming)!) + gap;
        const ranked = order().filter((id) => id !== naming);
        const { shown } = planBar({
            widths: ranked.map((id) => width(items.get(id)!) + gap),
            pinned: 0,
            available: bar.clientWidth - fixed,
            stripExtra: 0,
        });
        setFolded(ranked.slice(shown));
    };
    createEffect(
        on(
            () => props.phone,
            (phone) => {
                if (phone || typeof ResizeObserver === 'undefined') return;
                const observer = new ResizeObserver(measure);
                observer.observe(bar!);
                for (const child of bar!.children) observer.observe(child);
                measure();
                onCleanup(() => observer.disconnect());
            },
        ),
    );

    /**
     * Một nút của `PRIORITY`: trên thanh, hay (có `close`) trong menu "Thêm". Việc mở hộp từ
     * "Thêm" đóng menu trước, và hộp lấy nút "Thêm" làm chỗ mở.
     */
    const tool = (id: ToolId, close?: () => void): JSX.Element => {
        const labelled = close !== undefined;
        const run = (el: HTMLButtonElement, action: (from: HTMLButtonElement) => void) => {
            close?.();
            action(close ? moreButton! : el);
        };
        const shared = { ws: props.ws, actions: props.actions, locale: props.locale, labelled };
        switch (id) {
            case 'indicators':
                return (
                    <ActionButton
                        icon="fx"
                        label={tt('toolbar.indicators')}
                        labelled={labelled}
                        text
                        popup
                        onRun={(el) => run(el, (from) => props.onIndicators!(from))}
                    />
                );
            case 'chartType':
                return <SeriesTypeMenu {...shared} notices={props.templates?.notices} />;
            case 'undo':
            case 'redo': {
                const can = () =>
                    id === 'undo' ? props.drawing!.view.canUndo : props.drawing!.view.canRedo;
                return (
                    <ActionButton
                        icon={id}
                        label={tt(`tool.${id}`)}
                        labelled={labelled}
                        disabled={!can() || props.drawing!.view.docState !== 'ready'}
                        onRun={(el) => run(el, () => props.drawing!.actions[id]())}
                    />
                );
            }
            case 'compare':
                return (
                    <ActionButton
                        {...barAction('compare', tt)}
                        labelled={labelled}
                        popup
                        expanded={open()?.kind === 'compare'}
                        ref={(el) => !labelled && (compareButton = el)}
                        onRun={(el) =>
                            run(el, () => {
                                if (open()?.kind !== 'compare') return openPopover('compare');
                                closePopover(false);
                            })
                        }
                    />
                );
            case 'templates':
                return <TemplatesControl {...shared} {...props.templates!} />;
            case 'replay':
                return (
                    <ActionButton
                        {...barAction('replay', tt)}
                        labelled={labelled}
                        text
                        disabled={!props.replayReady}
                        onRun={(el) => run(el, () => props.onReplay!())}
                    />
                );
            case 'layout':
                return <LayoutMenu {...shared} notices={props.templates?.notices} />;
            case 'sync':
                return <SyncMenu {...shared} />;
            case 'fullscreen':
                return (
                    <FullscreenButton root={props.root} locale={props.locale} labelled={labelled} />
                );
        }
    };
    const item = (id: ToolId) => (
        <Show when={present(id)}>
            <span
                ref={(el) => items.set(id, el)}
                class="tb-item"
                classList={{ folded: isFolded(id) }}
                data-tb={id}
                aria-hidden={isFolded(id) ? 'true' : undefined}
            >
                {id === 'undo' && <span class="top-bar-divider" aria-hidden="true" />}
                {tool(id)}
            </span>
        </Show>
    );

    /** Menu "Thêm": nút đã gập theo thứ tự ưu tiên, rồi các việc luôn ở đây. */
    const moreChoices = (close: () => void) => {
        const entry = (
            id: keyof typeof ACTIONS,
            action: (from: HTMLButtonElement) => void,
            value?: string,
        ) => (
            <ActionButton
                {...barAction(id, tt)}
                labelled
                value={value}
                onRun={() => {
                    close();
                    action(moreButton!);
                }}
            />
        );
        const tools = props.tools;
        return (
            <>
                <For each={folded()}>{(id) => tool(id, close)}</For>
                <Show when={folded().length > 0}>
                    <MenuSeparator />
                </Show>
                <UiScaleMenu ws={props.ws} actions={props.actions} locale={props.locale} labelled />
                {MORE_ACTIONS.filter((id) => !elsewhere(id)).map((id) =>
                    id === 'shareLink'
                        ? props.onShare && entry(id, (from) => props.onShare!(from))
                        : tools &&
                          entry(
                              id,
                              () => tools[id](),
                              id === 'commandPalette' ? tools.paletteKey : undefined,
                          ),
                )}
            </>
        );
    };

    // --- Ô tìm mã và ô nhập khung: đặt dưới nút mở, kẹp trong khung nhìn; bấm ra ngoài, đổi cỡ,
    // cuộn thì đóng. Mỗi lúc chỉ một ô.
    let symbolButton: HTMLButtonElement | undefined;
    let intervalButton: HTMLButtonElement | undefined;
    let compareButton: HTMLButtonElement | undefined;
    let popover: HTMLDivElement | undefined;
    let anchor: HTMLButtonElement | undefined;
    /** Nơi nhận lại tiêu điểm khi đóng. */
    let opener: HTMLElement | null = null;
    const [open, setOpen] = createSignal<{
        kind: 'search' | 'interval' | 'compare';
        initial: string;
        style: JSX.CSSProperties;
    } | null>(null);
    const searching = () => open()?.kind === 'search';
    let openWidth = 0;
    const closePopover = (refocus: boolean) => {
        setOpen(null);
        // Chọn khung thường thì nút khung tuỳ chỉnh (có thể là chỗ đã mở) bị gỡ: về nút mở ô.
        if (refocus) focusBack(opener, anchor);
    };
    const openPopover = (
        kind: 'search' | 'interval' | 'compare',
        initial = '',
        keyboard = false,
        from?: HTMLElement,
    ) => {
        // Nút so sánh đã gập thì ô mở dưới "Thêm"; điện thoại không có cả hai: dưới nút mã.
        anchor =
            kind === 'interval'
                ? intervalButton!
                : kind === 'compare'
                  ? compareButton?.isConnected && !isFolded('compare')
                      ? compareButton
                      : moreButton?.isConnected
                        ? moreButton
                        : symbolButton!
                  : symbolButton!;
        // Mở bằng bàn phím thì đóng trả tiêu điểm về chỗ cũ (ô biểu đồ); còn lại về nút mở.
        const active = document.activeElement as HTMLElement | null;
        const back = keyboard || kind === 'interval';
        // Đang đứng trong ô nổi sắp bị thay thì giữ chỗ trả tiêu điểm của lần mở trước.
        if (!popover?.contains(active))
            opener = from ?? (back && active && active !== document.body ? active : anchor);
        const r = anchor.getBoundingClientRect();
        openWidth = window.innerWidth;
        const max = kind === 'interval' ? INTERVAL_WIDTH : POPOVER_WIDTH;
        const width = Math.min(max, openWidth - 2 * MARGIN);
        const left = Math.max(MARGIN, Math.min(r.left, openWidth - width - MARGIN));
        const style = { top: `${r.bottom + 2}px`, left: `${left}px`, width: `${width}px` };
        setOpen({ kind, initial, style });
    };
    props.onPopoverApi?.({
        openSearch: (initial) => openPopover('search', initial, true),
        openInterval: (initial) => openPopover('interval', initial, true),
        openCompare: (from) => openPopover('compare', '', true, from),
    });
    // Bàn phím ảo của điện thoại mở ra làm khung nhìn thấp đi (và có thể cuộn trang): lúc đang
    // gõ trong ô tìm thì bỏ qua lần đổi cỡ chỉ đổi chiều cao và lần cuộn của cả trang.
    const typing = () => popover?.contains(document.activeElement) === true;
    createEffect(() => {
        if (open() === null) return;
        const onOutside = (event: Event) => {
            const target = event.target as Node;
            if (popover?.contains(target) || anchor?.contains(target)) return;
            closePopover(false);
        };
        const onScroll = (event: Event) => {
            const target = event.target as Node;
            if (popover?.contains(target) || (target === document && typing())) return;
            closePopover(false);
        };
        const onResize = () => {
            if (window.innerWidth === openWidth && typing()) return;
            closePopover(false);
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
        <div ref={(el) => (bar = el)} class="top-bar" role="group" aria-label={tt('toolbar.bar')}>
            <button
                ref={(el) => (symbolButton = el)}
                type="button"
                class="symbol-select"
                aria-label={`${tt('search.symbol')}: ${slot().symbol}`}
                title={tt('search.symbol')}
                aria-haspopup="dialog"
                aria-expanded={searching()}
                onClick={() => {
                    if (!searching()) return openPopover('search');
                    closePopover(false);
                }}
            >
                <span class="ticker">{slot().symbol}</span>
                <Show when={known()?.name}>
                    <span class="symbol-name">{known()!.name}</span>
                </Show>
                <Show when={exchangeLabel(known()?.exchange ?? null)}>
                    {(exchange) => <span class="symbol-exchange">{exchange()}</span>}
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
                <Show when={!isDailyTimeframe(slot().timeframe)}>
                    <button
                        type="button"
                        class="active"
                        aria-pressed="true"
                        aria-haspopup="dialog"
                        onClick={() => openPopover('interval', slot().timeframe)}
                        aria-label={formatTimeframe(slot().timeframe, tt, t).name}
                        title={formatTimeframe(slot().timeframe, tt, t).name}
                    >
                        {formatTimeframe(slot().timeframe, tt, t).short}
                    </button>
                </Show>
            </div>
            <button
                ref={(el) => (intervalButton = el)}
                type="button"
                class="tb-button"
                aria-label={tt('toolbar.customTimeframe')}
                title={tt('toolbar.customTimeframe')}
                aria-haspopup="dialog"
                aria-expanded={open()?.kind === 'interval'}
                onClick={() => {
                    if (open()?.kind !== 'interval') return openPopover('interval');
                    closePopover(false);
                }}
            >
                <Icon name="plus" size={18} />
            </button>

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
                {/* Thứ tự nhìn thấy; thứ tự gập là `PRIORITY`. */}
                {item('chartType')}
                {item('indicators')}
                {item('compare')}
                {item('templates')}
                {item('replay')}
                {item('undo')}
                {item('redo')}

                <span class="top-bar-spacer" aria-hidden="true" />

                {item('layout')}
                {item('sync')}
                {item('fullscreen')}
                <MenuButton
                    class="tb-button"
                    label={tt('toolbar.more')}
                    align="right"
                    ref={(el) => (moreButton = el)}
                    menu={moreChoices}
                >
                    <Icon name="more" size={18} />
                </MenuButton>
            </Show>

            {/* `keyed`: mở lại với số khác là ô mới. */}
            <Show when={open()} keyed>
                {(popup) => (
                    <Portal
                        mount={(document.fullscreenElement as HTMLElement | null) ?? document.body}
                    >
                        <div
                            ref={(el) => (popover = el)}
                            class="symbol-popover"
                            role="dialog"
                            aria-label={tt(
                                popup.kind === 'search'
                                    ? 'search.symbol'
                                    : popup.kind === 'compare'
                                      ? 'compare.pick'
                                      : 'nav.intervalEntry',
                            )}
                            style={popup.style}
                            onKeyDown={(event) => {
                                if (event.key !== 'Escape') return;
                                // `defaultPrevented`: ngăn "Thêm" và ngăn kéo bên dưới không đóng theo.
                                event.preventDefault();
                                event.stopPropagation();
                                closePopover(true);
                            }}
                        >
                            <Show
                                when={popup.kind !== 'interval'}
                                fallback={
                                    <IntervalEntry
                                        locale={props.locale}
                                        initial={popup.initial}
                                        onChoose={(tf) => {
                                            props.actions.setTimeframe(index(), tf);
                                            closePopover(true);
                                        }}
                                        onClose={() => closePopover(true)}
                                    />
                                }
                            >
                                <SymbolSearch
                                    ws={props.ws}
                                    actions={props.actions}
                                    locale={props.locale}
                                    initialQuery={popup.initial}
                                    label={
                                        popup.kind === 'compare' ? tt('compare.pick') : undefined
                                    }
                                    onPick={(symbol) => {
                                        if (popup.kind === 'compare') {
                                            const s = slot();
                                            if (
                                                symbol === s.symbol ||
                                                s.compare.some((each) => each.symbol === symbol)
                                            )
                                                return tt('compare.same');
                                            if (!props.actions.addComparison(index(), symbol))
                                                return tt('compare.full');
                                        } else props.actions.setSymbol(index(), symbol);
                                        closePopover(true);
                                    }}
                                    onClose={() => closePopover(true)}
                                />
                            </Show>
                        </div>
                    </Portal>
                )}
            </Show>
        </div>
    );
}
