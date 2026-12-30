/**
 * Ctrl/Cmd+K: mã và mọi lệnh trong một ô, chạy bằng bàn phím. Dựa trên broker_intelligence
 * `frontend/src/components/CommandPalette.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, mã tìm ở
 * máy chủ (`searchSymbols`), Esc ở pha capture thay cho `escape.ts`, điện thoại là CSS (cùng hộp,
 * cao hết màn hình). Cả file này và `commands.ts` luôn nạp chậm (`LazyPanel`), nên phần dựng lệnh
 * từ terminal (`CommandPaletteHost`) cũng ở đây.
 */
import {
    createEffect,
    createMemo,
    createSignal,
    on,
    onCleanup,
    onMount,
    untrack,
    type JSX,
} from 'solid-js';
import type { Locale } from '@core/i18n';
import { searchSymbols, type SymbolHit } from '../data/symbols';
import { loadTerminalCatalog, terminalT } from '../i18n';
import { MAX_INDICATORS, type AddOutcome } from '../indicators/instance';
import type { DefId } from '../indicators/user';
import {
    buildCommands,
    loadCommandRecents,
    rankCommands,
    rememberCommand,
    startsName,
    symbolCommands,
    type Command,
} from '../shortcuts/commands';
import type { ShortcutOverrides } from '../shortcuts/overrides';
import type { ShortcutId } from '../shortcuts/registry';
import type { DrawingStore } from '../state/drawing';
import type { NoticeStore } from '../state/notices';
import type { WorkspaceActions } from '../state/workspace';
import { isDrawerMode, type LayoutMode } from '../workspace/layout-mode';
import { SYMBOL_PATTERN, type TerminalWorkspace } from '../workspace/storage';
import { loadChartTemplates } from '../workspace/templates';
import { applyTemplate } from './ChartTemplateMenu';
import { focusBack, trapTab } from './dialogFocus';
import type { Held } from './holdKeys';
import { Icon } from './icons';
import { SearchPicker } from './SearchPicker';
import type { OpenTool } from './tools/types';

const DEBOUNCE_MS = 150;

export function CommandPalette(props: {
    locale: Locale;
    commands: readonly Command[];
    storage: Storage | null;
    /** Chữ đã gõ trước khi ô nhập có mặt (chunk còn tải). */
    initialQuery?: string;
    /** Enter cũng đã gõ lúc ấy: chạy lại khi lời hứa xong (danh sách lệnh đã đủ). */
    enterAfter?: Promise<unknown>;
    onSymbol(symbol: string): void;
    onClose(): void;
}): JSX.Element {
    const tt = terminalT(props.locale);
    const recents = loadCommandRecents(props.storage);
    // Đọc trước khi ô tìm lấy tiêu điểm: chỗ đã bấm Ctrl+K.
    const opener = document.activeElement as HTMLElement | null;
    const close = () => {
        props.onClose();
        focusBack(opener);
    };
    const [query, setQuery] = createSignal(props.initialQuery ?? '');
    const [found, setFound] = createSignal<{ query: string; hits: readonly SymbolHit[] }>({
        query: '',
        hits: [],
    });

    createEffect(
        on(query, (typed) => {
            const q = typed.trim();
            if (q === '') return;
            const controller = new AbortController();
            const timer = setTimeout(() => {
                searchSymbols(q, { kind: 'ALL', limit: 8 }, controller.signal).then(
                    (hits) => controller.signal.aborted || setFound({ query: typed, hits }),
                    // Mạng lỗi thì chỉ còn các lệnh.
                    () => controller.signal.aborted || setFound({ query: typed, hits: [] }),
                );
            }, DEBOUNCE_MS);
            onCleanup(() => {
                clearTimeout(timer);
                controller.abort();
            });
        }),
    );

    const pending = () => query().trim() !== '' && found().query !== query();
    const symbols = (hits: readonly { symbol: string; name: string }[]) =>
        symbolCommands(query(), hits, recents, props.locale, props.onSymbol);
    const rows = createMemo(() => {
        const ranked = rankCommands(
            [...symbols(pending() ? [] : found().hits), ...props.commands],
            query(),
            recents,
        );
        // Kết quả chưa về: như ô tìm mã của thanh trên, mã vừa gõ đứng đầu để Enter mở đúng mã đó.
        // Từ 4 ký tự, lệnh mà tên (ở ngôn ngữ nào) bắt đầu bằng chữ đã gõ ("replay") đứng trên mã;
        // lệnh chỉ khớp chỗ khác đứng dưới. Tới 3 ký tự thì mã luôn đứng đầu: đó là mã cổ phiếu.
        const typed = query().trim().toUpperCase();
        if (!pending() || !SYMBOL_PATTERN.test(typed)) return ranked;
        const named = (command: Command) => typed.length > 3 && startsName(command, query());
        return [
            ...ranked.filter(named),
            ...symbols([{ symbol: typed, name: '' }]),
            ...ranked.filter((command) => !named(command)),
        ];
    });

    onMount(() => {
        // Pha capture: Esc đóng hộp trước khi tới ngăn kéo hay biểu đồ khuất sau.
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            close();
        };
        document.addEventListener('keydown', onKey, true);
        onCleanup(() => document.removeEventListener('keydown', onKey, true));
        // Enter đã gõ lúc chunk còn tải: chạy khi tên lệnh đã đủ (catalog `en`). Gõ thêm thì bỏ;
        // hộp đã đóng thì ô nhập đã rời trang.
        void props.enterAfter?.then(() => {
            const input = box?.querySelector('input');
            if (input?.value === props.initialQuery)
                input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        });
    });

    let box: HTMLDivElement | undefined;
    return (
        <>
            <div class="command-backdrop" onPointerDown={close} />
            <div
                ref={(el) => (box = el)}
                class="command-palette"
                role="dialog"
                aria-modal="true"
                // Bấm chỗ trống trong hộp: tiêu điểm ở lại, Tab vẫn đi vòng.
                tabIndex={-1}
                aria-label={tt('palette.title')}
                onKeyDown={(event) => {
                    if (event.key === 'Tab') trapTab(event, box!, 'input, button');
                }}
            >
                <header class="command-head">
                    <h2>{tt('palette.title')}</h2>
                    <button
                        type="button"
                        class="command-close"
                        title={tt('settings.close')}
                        aria-label={tt('settings.close')}
                        onClick={close}
                    >
                        <Icon name="close" />
                    </button>
                </header>
                <SearchPicker<Command>
                    items={rows()}
                    label={tt('palette.title')}
                    placeholder={tt('palette.placeholder')}
                    emptyText={pending() ? '' : tt('palette.empty')}
                    initialQuery={props.initialQuery}
                    onQuery={setQuery}
                    keepHighlight
                    onClose={close}
                    onChoose={(command) => {
                        rememberCommand(command.id, props.storage);
                        // Đóng trước: lệnh có thể mở hộp của nó (tới ngày, phím tắt).
                        close();
                        command.run();
                    }}
                    renderItem={(command) => (
                        <>
                            <span class="search-label">{command.label}</span>
                            <span class="search-name">{command.detail}</span>
                            <span class="search-meta">{tt(`palette.${command.group}`)}</span>
                        </>
                    )}
                />
            </div>
        </>
    );
}

/** Thứ terminal đưa cho bảng lệnh. */
export interface PaletteDeps {
    locale: Locale;
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    drawing: DrawingStore;
    notices: Pick<NoticeStore, 'push'>;
    storage: Storage | null;
    shortcuts: Partial<Record<ShortcutId, () => void>>;
    overrides: ShortcutOverrides;
    mode: LayoutMode;
    onTab(tab: 'indicators' | 'watchlist' | 'chart'): void;
    addIndicator(defId: DefId): AddOutcome;
    screenshot(): void;
    share(opener: HTMLElement): void;
    /** Mở ô tìm mã ở chế độ so sánh cho ô đang chọn. */
    compare?(): void;
    /** Mở hộp "Cài đặt biểu đồ". */
    chartSettings?(): void;
    /** Mở trình soạn công thức. */
    formulaEditor?(): void;
    openTool: OpenTool;
    /** Sang trang Lọc mã. */
    openScan(): void;
}

/** Dựng danh sách lệnh một lần mỗi lần mở. */
export function CommandPaletteHost(props: {
    deps: PaletteDeps;
    /** Đọc một lần lúc dựng: phím gõ trong lúc chunk này còn tải. */
    held(): Held;
    onClose(): void;
}): JSX.Element {
    const held = props.held();
    const { locale, ws, actions, drawing, notices, storage, mode, onTab } = props.deps;
    const tt = terminalT(locale);
    // Lệnh tìm được bằng tên ở mọi ngôn ngữ, mà trang tiếng Việt không nạp catalog `en`: nạp ở đây
    // (chunk này đã nạp chậm), tới thì dựng lại; trong lúc chờ, hay tải hỏng, chỉ tìm theo tên Việt.
    const [catalogs, setCatalogs] = createSignal(0);
    const catalogSettled = Promise.all([
        loadTerminalCatalog('en'),
        import('../../core/i18n/load-en'),
    ]).then(
        () => setCatalogs(1),
        () => {},
    );
    const build = () =>
        buildCommands({
            locale,
            actions: props.deps.shortcuts,
            overrides: props.deps.overrides,
            templates: loadChartTemplates(storage),
            onTool: (kind) => drawing.actions.pickTool(kind),
            onIndicator: (defId) => {
                const outcome = props.deps.addIndicator(defId);
                if (outcome.ok) return;
                if (outcome.reason === 'limit')
                    notices.push('indicators.limit', { max: MAX_INDICATORS });
                else notices.push('indicators.once', { name: tt(`indicator.${defId}`) });
            },
            onPage: (page) => {
                if (page === 'alerts') {
                    const { symbol } = ws.slots[ws.activeSlot]!;
                    return props.deps.openTool(page, { kind: 'PRICE', symbol, level: null });
                }
                // Điện thoại: hai trang này có thẻ riêng.
                if (mode === 'phone' && (page === 'watchlist' || page === 'indicators'))
                    onTab(page);
                else {
                    // Như đổi thẻ: đóng tấm và ngăn "Thêm" đang mở rồi mới mở trang.
                    if (mode === 'phone') onTab('chart');
                    actions.setSidebar({ page, collapsed: false }, !isDrawerMode(mode));
                }
            },
            onTimeframe: (timeframe) => actions.setTimeframe(ws.activeSlot, timeframe),
            onSeriesType: (seriesType) => actions.setSlot(ws.activeSlot, { seriesType }),
            onChartType: (chartType) => actions.setSlot(ws.activeSlot, { chartType }),
            onCompare: props.deps.compare,
            onChartSettings: props.deps.chartSettings,
            onFormulaEditor: props.deps.formulaEditor,
            onScan: props.deps.openScan,
            onTester: () => props.deps.openTool('tester'),
            onLayout: (layout) => actions.setLayout(layout),
            onTemplate: (template) => applyTemplate(template, { ws, actions, notices }),
            onScreenshot: props.deps.screenshot,
            onShare: () => props.deps.share(document.activeElement as HTMLElement),
        });
    // Dựng một lần mỗi lần mở, thêm một lần khi catalog `en` tới.
    const commands = createMemo(() => {
        catalogs();
        return untrack(build);
    });
    return (
        <CommandPalette
            locale={locale}
            commands={commands()}
            storage={storage}
            initialQuery={held.text}
            enterAfter={held.enter ? catalogSettled : undefined}
            onSymbol={(symbol) => actions.setSymbol(ws.activeSlot, symbol.toUpperCase())}
            onClose={props.onClose}
        />
    );
}
