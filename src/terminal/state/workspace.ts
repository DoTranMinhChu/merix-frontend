/**
 * Store không gian làm việc của terminal (`solid-js/store`). Mỗi action tính trạng thái mới bằng
 * hàm thuần của `workspace/storage.ts`, đưa vào store bằng `reconcile`, rồi ghi `merix.workspace`.
 * Mã của ô đang chọn đổi thì URL và tiêu đề trang đổi theo. Trang khác ghi khoá đó thì store đọc theo
 * mà không ghi lại; mã, ô đang chọn, thứ đang hiện tạm và ô đang phát lại vẫn là của trang này.
 */
import { createSignal, onCleanup } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import type { ChartTimeframe } from '@merix/market';
import { PUBLIC_APP_NAME } from 'astro:env/client';
import { localePath, type Locale } from '@core/i18n';
import { leftBehind, reloadPage } from '../../account/boot';
import {
    addInstance,
    fitList,
    MAX_INDICATORS,
    ONE_PER_CHART,
    patchInstance,
    restoreInstance,
    upgradeInstance,
    type AddOutcome,
    type IndicatorInstance,
    type IndicatorPatch,
} from '../indicators/instance';
import { hasOwnPane } from '../indicators/layer';
import { effectiveParams } from '../indicators/resolve';
import { builtinById } from '../indicators/registry';
import { isUserDefId, type DefId } from '../indicators/user';
import {
    addComparison,
    applySync,
    DEFAULT_WORKSPACE,
    keepChosenPage,
    readWorkspace,
    rememberSymbol,
    removeComparison,
    resetChartSettings,
    setChartSettings,
    setLayout,
    setPanel,
    setSlot,
    SLOTS_PER_LAYOUT,
    SYMBOL_PATTERN,
    toggleComparisonHidden,
    toggleFavouriteSymbol,
    WORKSPACE_KEY,
    writeWorkspace,
    type ChartSettings,
    type ChartSlot,
    type CompareEntry,
    type LayoutId,
    type SidebarState,
    type SyncAxis,
    type TerminalWorkspace,
    type ToolState,
    type UiScale,
} from '../workspace/storage';
import { currentLayoutMode, isDrawerMode } from '../workspace/layout-mode';
import type { NoticeStore } from './notices';

export interface WorkspaceActions {
    setLayout(layout: LayoutId): void;
    focusSlot(index: number): void;
    /** `applySync` + `rememberSymbol`; ô đang chọn thì đổi URL. */
    setSymbol(index: number, symbol: string): void;
    /** `applySync`. */
    setTimeframe(index: number, timeframe: ChartTimeframe): void;
    setSlot(
        index: number,
        patch: Partial<
            Pick<
                ChartSlot,
                'seriesType' | 'range' | 'chartType' | 'chartTypeParams' | 'realPrices' | 'scale'
            >
        >,
    ): void;
    /** `false` khi bị từ chối (trùng, đủ 5, sai mẫu): không ghi gì. */
    addComparison(index: number, symbol: string, at?: number): boolean;
    removeComparison(index: number, symbol: string): void;
    toggleComparisonHidden(index: number, symbol: string): void;
    /** Giá trị `undefined` xoá trường (về mặc định của ô). */
    setChartSettings(patch: { [K in keyof ChartSettings]?: ChartSettings[K] | undefined }): void;
    resetChartSettings(): void;
    /** `persist=false`: mở/đóng tạm, không được lưu (như `setSidebar`). */
    setPanel(patch: Partial<TerminalWorkspace['panel']>, persist?: boolean): void;
    /** Thay cả không gian làm việc trong một lần ghi (liên kết chia sẻ, hoàn tác). */
    replaceWorkspace(next: TerminalWorkspace): void;
    /** Bị từ chối (đủ 12, Khối lượng hay VPVR thứ hai) thì không ghi gì. */
    addIndicator(index: number, defId: DefId): AddOutcome;
    updateIndicator(index: number, id: string, patch: IndicatorPatch): void;
    /**
     * Đổi một chỉ báo thư viện sang phiên bản khác, giữ chỗ trong danh sách. Trả phiên bản mới (id
     * mới); `null` khi không có gì để đổi, kể cả khi nó là chỉ báo dựng sẵn hay bản nháp.
     */
    upgradeIndicator(index: number, id: string, versionId: number): IndicatorInstance | null;
    /** Phiên bản đã gỡ và chỗ của nó, cho hoàn tác; `null` khi không có. */
    removeIndicator(index: number, id: string): { removed: IndicatorInstance; at: number } | null;
    /** Đổi chỗ với phiên bản liền trước hay liền sau có khung riêng (PF14); ở đầu hay cuối thì thôi. */
    moveIndicator(index: number, id: string, delta: -1 | 1): void;
    /** Thay cả danh sách (bộ chỉ báo, hoàn tác), qua `fitList`. */
    setIndicators(index: number, list: readonly IndicatorInstance[]): void;
    /** Tỉ lệ chiều cao sau một lần kéo, theo id phiên bản: một lần ghi. */
    setIndicatorHeights(index: number, heights: Readonly<Record<string, number>>): void;
    setSync(axis: SyncAxis, on: boolean): void;
    toggleMaximize(index: number): void;
    setUiScale(scale: UiScale): void;
    /** `persist=false`: chế độ ngăn kéo (task 10), mở/đóng không được lưu. */
    setSidebar(patch: Partial<SidebarState>, persist?: boolean): void;
    /** Hết chế độ ngăn kéo: thanh bên về trạng thái đã lưu, ở trang đang xem. */
    dockSidebar(): void;
    toggleFavourite(symbol: string): void;
    setTools(patch: Partial<ToolState>): void;
    /**
     * Thay các chỉ báo hiện tạm ở ô đang chọn: thấy trên màn hình, không được lưu cho tới khi người dùng
     * chỉnh nó, tự thêm nó, hay `keepTransient`. Ẩn hay hiện nó thì chưa phải là giữ. `added` là những
     * cái ô chưa cho thấy; `full` khi thiếu chỗ.
     */
    setTransient(wanted: readonly IndicatorInstance[]): {
        added: readonly IndicatorInstance[];
        full: boolean;
    };
    /** Giữ hẳn các chỉ báo đang hiện tạm. */
    keepTransient(): void;
    /** Chỉ báo của một ô, trừ những cái đang hiện tạm. Đọc trong memo thì tính lại khi nó đổi. */
    ownIndicators(index: number): readonly IndicatorInstance[];
}

const activeSymbol = (ws: TerminalWorkspace) => ws.slots[ws.activeSlot]?.symbol;

/** Màu của `PALETTE` cho đường trung bình hiện tạm, trừ màu của nến. */
const SPARE_COLOURS = ['#A78BFA', '#F472B6', '#2DD4BF', '#FBBF24'];
const lineColour = ({ defId, plots }: IndicatorInstance) =>
    (plots?.['0']?.color ?? builtinById(defId)?.color)?.toUpperCase();
/** Đường trung bình trùng màu với một đường đang thấy thì mang màu khác. */
function recolour(each: IndicatorInstance, list: readonly IndicatorInstance[]): IndicatorInstance {
    const taken = list.filter(({ hidden }) => !hidden).map(lineColour);
    if (!['sma', 'ema', 'wma', 'wilders'].includes(each.defId) || !taken.includes(lineColour(each)))
        return each;
    const color = SPARE_COLOURS.find((spare) => !taken.includes(spare));
    return color ? { ...each, plots: { '0': { color } } } : each;
}

/**
 * Bản sao không còn tham chiếu chung nào. `reconcile` sửa tại chỗ: một đối tượng hai ô cùng trỏ tới
 * (hay của `DEFAULT_WORKSPACE`) sẽ đổi theo ô kia. `structuredClone` giữ tham chiếu chung, JSON thì
 * không, và kho vốn chỉ chứa dữ liệu JSON.
 */
const detach = (value: TerminalWorkspace): TerminalWorkspace =>
    JSON.parse(JSON.stringify(value)) as TerminalWorkspace;

export function createWorkspaceStore(opts: {
    initial: TerminalWorkspace;
    storage: Storage | null;
    locale: Locale;
    /** `false` khi terminal nằm trong một trang khác: không đụng địa chỉ và tiêu đề của trang ấy. */
    address?: boolean;
    /** Ô đang phát lại: đổi nến của nó thì mất lượt phát. */
    replaying?(index: number): boolean;
    /** Kho không ghi bố cục: gọi một lần, khi người dùng vừa đổi thứ mà nơi khác thì được lưu. */
    onUnsaved?(): void;
    /** Lần ghi vừa rồi không được; không gọi lại tới khi đã có lần ghi được. */
    onSaveError?(reason: 'newer' | 'failed'): void;
}): { ws: TerminalWorkspace; actions: WorkspaceActions } {
    const { storage, locale } = opts;
    const address = opts.address ?? true;
    const [ws, setWs] = createStore<TerminalWorkspace>(detach(opts.initial));
    // Thanh bên đã lưu: lần mở/đóng ngăn kéo không lọt vào các lần ghi sau.
    let savedSidebar = opts.initial.sidebar;
    let savedPanel = opts.initial.panel;

    const chartUrl = (symbol: string) => localePath(locale, '/asset/' + symbol);
    // Store giữ URL. Terminal không đẩy mục lịch sử nào cho mã, nên mỗi `popstate` trong trang (đóng
    // ngăn "Thêm" sau khi mã đổi trong ngăn) phải quay về đúng mã đang xem, không về mã cũ.
    const onPop = () => {
        const symbol = activeSymbol(unwrap(ws));
        if (symbol === undefined) return;
        // Dán liên kết vào tab đang mở: trình duyệt phát `popstate` trước `hashchange`, nên giữ hash
        // lại cho `Terminal` đọc (đọc xong nó tự xoá).
        const link = /^#(view|add|fork|scan|indicator)=/.test(location.hash) ? location.hash : '';
        history.replaceState(history.state, '', chartUrl(symbol) + link);
    };
    if (address) {
        window.addEventListener('popstate', onPop);
        onCleanup(() => window.removeEventListener('popstate', onPop));
    }

    // Id của chỉ báo hiện tạm → thứ được ghi thay nó: không gì cả, hay Khối lượng (VPVR) người dùng đã ẩn mà
    // nó đứng thay, vì mỗi biểu đồ chỉ có một. Cái đã gỡ vẫn ở đây: hoàn tác đưa nó về là đồ tạm.
    const transient = new Map<string, IndicatorInstance | null>();
    const [marks, touchMarks] = createSignal(undefined, { equals: false });
    /** Từ đây là chỉ báo của người dùng, như đang thấy. */
    const makeOwn = (id: string) => {
        transient.delete(id);
        touchMarks();
    };
    const kept = (list: readonly IndicatorInstance[]) =>
        list.flatMap((each) => (transient.has(each.id) ? (transient.get(each.id) ?? []) : each));
    let failing = false;
    const save = (next: TerminalWorkspace) => {
        const slots = next.slots.map((slot) => ({ ...slot, indicators: kept(slot.indicators) }));
        const doc = { ...next, slots, sidebar: savedSidebar, panel: savedPanel };
        const outcome = writeWorkspace(doc, storage);
        if (outcome !== 'saved' && !failing) opts.onSaveError?.(outcome);
        failing = outcome !== 'saved';
    };
    let { onUnsaved } = opts;
    /** Mã, ngăn, ô đang chọn và kiểu con trỏ vẽ thì không ai coi là việc đã làm trên biểu đồ. */
    const work = ({
        layout,
        sync,
        uiScale,
        chartSettings,
        favouriteSymbols,
        slots,
    }: TerminalWorkspace) =>
        JSON.stringify([
            [layout, sync, uiScale, chartSettings, favouriteSymbols],
            slots.map((slot) => ({ ...slot, symbol: '', indicators: kept(slot.indicators) })),
        ]);
    const untouched = onUnsaved && work(opts.initial);

    const commit = (next: TerminalWorkspace, persist = true) => {
        const before = unwrap(ws);
        if (next === before) return;
        const symbol = activeSymbol(next);
        const moved = address && symbol !== undefined && symbol !== activeSymbol(before);
        // Trước khi store đổi: `symbol/page.ts` chạy ngay lúc đó và đặt tiêu đề đủ, có tên công ty.
        if (moved) document.title = `${symbol} · ${PUBLIC_APP_NAME}`;
        setWs(reconcile(next));
        if (persist) save(next);
        if (persist && onUnsaved && work(next) !== untouched) {
            onUnsaved();
            onUnsaved = undefined;
        }
        // Giữ trạng thái của mục hiện tại: mục `merixSheet` của ngăn "Thêm" vẫn nhận ra được.
        if (moved) history.replaceState(history.state, '', chartUrl(symbol));
    };
    const cur = () => unwrap(ws);
    /** Cùng chỉ báo, cùng tham số. */
    const twin = (list: readonly IndicatorInstance[], wanted: IndicatorInstance) => {
        const params = JSON.stringify(effectiveParams(wanted));
        return list.find(
            (each) =>
                each.defId === wanted.defId && JSON.stringify(effectiveParams(each)) === params,
        );
    };
    const show = (each: IndicatorInstance) => patchInstance(each, { hidden: undefined });
    /** Thêm tạm vào `list` những cái người dùng chưa thấy trên đó. */
    const tryOn = (list: readonly IndicatorInstance[], wanted: readonly IndicatorInstance[]) => {
        const added: IndicatorInstance[] = [];
        let full = false;
        for (const each of wanted) {
            if (
                twin(
                    list.filter(({ hidden }) => !hidden),
                    each,
                )
            )
                continue;
            // Mỗi biểu đồ chỉ có một, và cái đang ẩn đã chiếm chỗ ấy.
            const only = ONE_PER_CHART.includes(each.defId)
                ? list.find(({ defId, hidden }) => defId === each.defId && hidden)
                : undefined;
            if (only) {
                // Bản sao: store sửa đối tượng tại chỗ.
                transient.set(each.id, structuredClone(only));
                const stand = { ...show(only), id: each.id };
                list = list.map((other) => (other === only ? stand : other));
                added.push(stand);
                continue;
            }
            const next = restoreInstance(list, recolour(each, list), list.length);
            if (next.length === list.length) full ||= list.length >= MAX_INDICATORS;
            else {
                list = next;
                transient.set(each.id, null);
                added.push(each);
            }
        }
        return { list, added, full };
    };

    /** Bố cục trang khác vừa ghi. Không ghi lại: hai trang cùng mở sẽ ghi qua ghi lại mãi. */
    const takeOver = (raw: string | null) => {
        // Trình duyệt đã sang người khác: bố cục đó không phải của trang này.
        if (raw === null || leftBehind()) return;
        const ours = cur();
        // Trang kia có thể còn chạy bản cũ, và viết ra "Theo dõi" theo nghĩa cũ.
        const device = JSON.stringify({ ...ours, sidebar: savedSidebar });
        const stored = readWorkspace(keepChosenPage(raw, device));
        // Hỏng, hay của ứng dụng mới hơn.
        if (stored === DEFAULT_WORKSPACE) return;
        const replaying = ours.slots.map((_, index) => opts.replaying?.(index) === true);
        const layout = replaying.includes(true) ? ours.layout : stored.layout;
        const fits = ours.activeSlot < SLOTS_PER_LAYOUT[layout];
        const placed = applySync(
            { ...stored, layout, activeSlot: fits ? ours.activeSlot : stored.activeSlot },
            fits ? ours.activeSlot : stored.activeSlot,
            { symbol: activeSymbol(ours) },
        );
        const slots = placed.slots.map((slot, index) => {
            const mine = ours.slots[index]!;
            if (replaying[index]) return mine;
            const trying = mine.indicators.filter(({ id }) => transient.has(id));
            return { ...slot, indicators: tryOn(slot.indicators, trying).list };
        });
        // Ngăn hay bảng mở tạm (và mọi ngăn kéo của màn hẹp) là của trang này.
        const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
        const docked = !isDrawerMode(currentLayoutMode()) && same(ours.sidebar, savedSidebar);
        const panel = same(ours.panel, savedPanel) ? stored.panel : ours.panel;
        savedSidebar = stored.sidebar;
        savedPanel = stored.panel;
        const next = {
            ...placed,
            slots,
            maximizedSlot: fits ? ours.maximizedSlot : null,
            sidebar: docked ? stored.sidebar : ours.sidebar,
            panel,
        };
        commit(detach(next), false);
    };
    if (storage !== null) {
        const follow = () => {
            try {
                takeOver(storage.getItem(WORKSPACE_KEY));
            } catch {
                /* Kho bị chặn: giữ bố cục trong bộ nhớ. */
            }
        };
        const onStorage = (event: StorageEvent) => {
            // Bộ đồng bộ tự phát sự kiện này khi kéo về bản của tài khoản, và tự mời tải lại trang. Đọc kho
            // chứ không đọc `newValue`: hai trang ghi cùng lúc thì bản trong kho mới là bản sau cùng.
            if (event.isTrusted && event.key === WORKSPACE_KEY) follow();
        };
        // Trang trở lại từ bfcache đã lỡ các sự kiện `storage`.
        const onShow = (event: PageTransitionEvent) => {
            if (event.persisted) follow();
        };
        window.addEventListener('storage', onStorage);
        window.addEventListener('pageshow', onShow);
        onCleanup(() => {
            window.removeEventListener('storage', onStorage);
            window.removeEventListener('pageshow', onShow);
        });
    }
    const shown = (index: number) => index >= 0 && index < SLOTS_PER_LAYOUT[cur().layout];
    const indicatorsOf = (index: number) => cur().slots[index]?.indicators;
    /** Ghi danh sách như đưa vào, không qua `fitList`: chỉ cho thao tác vốn giữ giới hạn. */
    const writeIndicators = (index: number, indicators: readonly IndicatorInstance[]) =>
        commit(setSlot(cur(), index, { indicators }));

    const actions: WorkspaceActions = {
        setLayout: (layout) => commit(setLayout(cur(), layout)),
        focusSlot: (index) => {
            if (shown(index) && index !== cur().activeSlot) commit({ ...cur(), activeSlot: index });
        },
        setSymbol: (index, symbol) => {
            if (!SYMBOL_PATTERN.test(symbol)) return;
            commit(rememberSymbol(applySync(cur(), index, { symbol }), symbol));
        },
        setTimeframe: (index, timeframe) => commit(applySync(cur(), index, { timeframe })),
        setSlot: (index, patch) => commit(setSlot(cur(), index, patch)),
        addIndicator: (index, defId) => {
            const list = indicatorsOf(index);
            // Ô không tồn tại: không có chỗ để thêm, không được báo là đã thêm.
            if (list === undefined) return { ok: false, reason: 'limit' };
            // Đang hiện tạm mà người dùng tự thêm: giữ chính nó, không thêm cái thứ hai.
            const added = twin(
                list.filter(({ id }) => transient.has(id)),
                { id: '', defId },
            );
            if (added) {
                makeOwn(added.id);
                writeIndicators(
                    index,
                    list.map((each) => (each === added ? show(each) : each)),
                );
                return { ok: true, list: [...indicatorsOf(index)!], added };
            }
            const outcome = addInstance(list, defId);
            if (outcome.ok) writeIndicators(index, outcome.list);
            return outcome;
        },
        updateIndicator: (index, id, patch) => {
            const list = indicatorsOf(index);
            if (!list?.some((each) => each.id === id)) return;
            // Người dùng đã chỉnh nó: từ đây là chỉ báo của họ. Con mắt chỉ cất một thứ tạm đi.
            if (transient.get(id) || Object.keys(patch).some((key) => key !== 'hidden'))
                makeOwn(id);
            writeIndicators(
                index,
                list.map((each) => (each.id === id ? patchInstance(each, patch) : each)),
            );
        },
        upgradeIndicator: (index, id, versionId) => {
            const list = indicatorsOf(index) ?? [];
            const old = list.find((each) => each.id === id);
            // Số sai thì lần đọc kho sau sẽ bỏ cả chỉ báo: thà không đổi.
            const defId = `lib:${versionId}`;
            if (!old?.defId.startsWith('lib:') || old.defId === defId || !isUserDefId(defId))
                return null;
            // Bản sao: store sửa đối tượng tại chỗ.
            const next = upgradeInstance(structuredClone(old), versionId);
            writeIndicators(
                index,
                list.map((each) => (each === old ? next : each)),
            );
            return structuredClone(next);
        },
        removeIndicator: (index, id) => {
            const list = indicatorsOf(index) ?? [];
            const at = list.findIndex((each) => each.id === id);
            if (at < 0) return null;
            // Bản sao: store sửa đối tượng tại chỗ, bản để hoàn tác phải đứng yên.
            const removed = structuredClone(list[at]!);
            writeIndicators(
                index,
                list.filter((each) => each.id !== id),
            );
            return { removed, at };
        },
        moveIndicator: (index, id, delta) => {
            const list = indicatorsOf(index) ?? [];
            const at = list.findIndex((each) => each.id === id);
            if (at < 0 || !hasOwnPane(list[at]!, list)) return;
            let to = at + delta;
            while (list[to] !== undefined && !hasOwnPane(list[to]!, list)) to += delta;
            if (list[to] === undefined) return;
            const next = [...list];
            [next[at], next[to]] = [list[to]!, list[at]!];
            writeIndicators(index, next);
        },
        setIndicators: (index, list) => writeIndicators(index, fitList(list)),
        setIndicatorHeights: (index, heights) => {
            const list = indicatorsOf(index);
            // Tỉ lệ không hữu hạn bị bỏ: NaN không được tới kho hay engine.
            const heightOf = (id: string) => {
                const height = heights[id];
                return height !== undefined && Number.isFinite(height) ? height : undefined;
            };
            if (!list?.some((each) => heightOf(each.id) !== undefined)) return;
            writeIndicators(
                index,
                list.map((each) => {
                    const height = heightOf(each.id);
                    // Kẹp vào miền lưu được (0,05–0,9), kẻo lần đọc sau bỏ tỉ lệ này.
                    return height === undefined
                        ? each
                        : patchInstance(each, { height: Math.min(0.9, Math.max(0.05, height)) });
                }),
            );
        },
        setSync: (axis, on) => commit({ ...cur(), sync: { ...cur().sync, [axis]: on } }),
        toggleMaximize: (index) => {
            if (!shown(index)) return;
            const ws = cur();
            commit({
                ...ws,
                activeSlot: index,
                maximizedSlot: ws.maximizedSlot === index ? null : index,
            });
        },
        setUiScale: (uiScale) => commit({ ...cur(), uiScale }),
        setSidebar: (patch, persist = true) => {
            // Bản lưu dựng từ bản đã lưu, không từ màn hình: lần mở/đóng ngăn kéo không được lưu kèm.
            if (persist) savedSidebar = { ...savedSidebar, ...patch };
            commit({ ...cur(), sidebar: { ...cur().sidebar, ...patch } }, persist);
        },
        dockSidebar: () =>
            commit({ ...cur(), sidebar: { ...savedSidebar, page: cur().sidebar.page } }, false),
        toggleFavourite: (symbol) => commit(toggleFavouriteSymbol(cur(), symbol)),
        setTools: (patch) => commit({ ...cur(), tools: { ...cur().tools, ...patch } }),
        addComparison: (index, symbol, at) => {
            const next = addComparison(cur(), index, symbol, at);
            if (next === cur()) return false;
            commit(next);
            return true;
        },
        removeComparison: (index, symbol) => commit(removeComparison(cur(), index, symbol)),
        toggleComparisonHidden: (index, symbol) =>
            commit(toggleComparisonHidden(cur(), index, symbol)),
        setChartSettings: (patch) => commit(setChartSettings(cur(), patch)),
        resetChartSettings: () => commit(resetChartSettings(cur())),
        setPanel: (patch, persist = true) => {
            // Bản lưu dựng từ bản đã lưu, giống `setSidebar`: lần mở/đóng tạm không được lưu kèm.
            const savedBefore = savedPanel;
            if (persist) savedPanel = setPanel({ ...cur(), panel: savedPanel }, patch).panel;
            const next = setPanel(cur(), patch);
            if (next !== cur()) commit(next, persist);
            // Màn hình không đổi nhưng bản lưu đổi (đóng tạm rồi đóng thật): vẫn phải ghi.
            else if (savedPanel !== savedBefore) save(next);
        },
        setTransient: (wanted) => {
            const now = cur();
            const { list, added, full } = tryOn(
                kept(now.slots[now.activeSlot]!.indicators),
                wanted,
            );
            const slots = now.slots.map((slot, i) => ({
                ...slot,
                indicators: i === now.activeSlot ? list : kept(slot.indicators),
            }));
            commit({ ...now, slots }, false);
            return { added, full };
        },
        keepTransient: () => {
            cur().slots.forEach(({ indicators }) => indicators.forEach(({ id }) => makeOwn(id)));
            save(cur());
        },
        ownIndicators: (index) => {
            marks();
            return kept(ws.slots[index]?.indicators ?? []);
        },
        replaceWorkspace: (next) => commit(detach(next)),
    };
    return { ws, actions };
}

/** Kho đang giữ dữ liệu của phiên bản mới hơn: chỉ trang đã cập nhật mới ghi được. */
export const noticeNewer = (notices: Pick<NoticeStore, 'push'>) =>
    notices.push('notice.newerData', undefined, { labelKey: 'notice.reload', run: reloadPage });

/** Gỡ mã so sánh kèm "Đã bỏ so sánh {symbol}" có nút hoàn tác; dùng chung cho chú giải và cây đối tượng. */
export function removeComparisonWithUndo(
    actions: Pick<
        WorkspaceActions,
        'addComparison' | 'removeComparison' | 'toggleComparisonHidden'
    >,
    notices: Pick<NoticeStore, 'push'> | undefined,
    index: number,
    symbol: string,
    /** Danh sách so sánh của ô `index` lúc đọc (gỡ, rồi bấm hoàn tác). */
    list: () => readonly CompareEntry[],
): void {
    // Đọc trước khi gỡ: store sửa mục tại chỗ.
    const at = list().findIndex((each) => each.symbol === symbol);
    if (at < 0) return;
    const hidden = list()[at]!.hidden === true;
    actions.removeComparison(index, symbol);
    notices?.push(
        'compare.removed',
        { symbol },
        {
            labelKey: 'toast.undo',
            // Về đúng chỗ cũ; đã thêm lại bằng tay thì thôi, danh sách đã đầy thì nói.
            run: () => {
                if (list().some((each) => each.symbol === symbol)) return;
                if (!actions.addComparison(index, symbol, at)) notices?.push('compare.full');
                else if (hidden) actions.toggleComparisonHidden(index, symbol);
            },
        },
    );
}
