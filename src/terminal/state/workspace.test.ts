// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEffect, createRoot, on } from 'solid-js';
import { newInstance, type IndicatorInstance } from '../indicators/instance';
import { quickInstance } from '../indicators/quick';
import {
    DEFAULT_CHART_TYPE_PARAMS,
    DEFAULT_WORKSPACE,
    readWorkspace,
    setLayout,
    setSlot,
    WORKSPACE_KEY,
    type TerminalWorkspace,
} from '../workspace/storage';
import { createWorkspaceStore, removeComparisonWithUndo } from './workspace';

/** Kho giả ghi lại mọi lần `setItem`. */
function memoryStorage() {
    const data = new Map<string, string>();
    return {
        data,
        getItem: (k: string) => data.get(k) ?? null,
        setItem: vi.fn((k: string, v: string) => void data.set(k, v)),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: () => null,
        length: 0,
    } satisfies Storage & { data: Map<string, string> };
}

const withStore = <T>(fn: (s: ReturnType<typeof createWorkspaceStore>) => T, opts = {}) =>
    createRoot((dispose) => {
        const store = createWorkspaceStore({
            initial: DEFAULT_WORKSPACE,
            storage: null,
            locale: 'vi',
            ...opts,
        });
        try {
            return fn(store);
        } finally {
            dispose();
        }
    });

/** Store sống tới `dispose`, để effect chạy và sự kiện tới được. */
function open(
    storage: Storage,
    initial = DEFAULT_WORKSPACE,
    more: (s: ReturnType<typeof createWorkspaceStore>) => void = () => {},
    replaying?: (index: number) => boolean,
) {
    return createRoot((dispose) => {
        const store = createWorkspaceStore({ initial, storage, locale: 'vi', replaying });
        more(store);
        return { store, dispose };
    });
}

/** Trang khác vừa ghi: trình duyệt đổi kho rồi mới báo. */
function otherTab(storage: Storage, next: TerminalWorkspace | string, isTrusted = true) {
    const newValue = typeof next === 'string' ? next : JSON.stringify(next);
    storage.setItem(WORKSPACE_KEY, newValue);
    const event = new StorageEvent('storage', { key: WORKSPACE_KEY, newValue });
    Object.defineProperty(event, 'isTrusted', { value: isTrusted });
    window.dispatchEvent(event);
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('createWorkspaceStore', () => {
    it('setLayout writes the workspace', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setLayout('quad');
                expect(ws.layout).toBe('quad');
                expect(storage.data.get(WORKSPACE_KEY)).toContain('"layout":"quad"');
            },
            { storage },
        );
    });

    it('a temporary indicator is shown, replaced and never saved until the user edits it', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                const shown = () => ws.slots[0]!.indicators.map((each) => each.defId);
                const saved = () =>
                    readWorkspace(storage.data.get(WORKSPACE_KEY)!).slots[0]!.indicators.map(
                        (each) => each.defId,
                    );
                const own = shown();
                actions.setTransient([newInstance('rsi')]);
                actions.setTransient([newInstance('macd')]);
                expect(shown()).toEqual([...own, 'macd']);
                actions.setLayout('quad');
                expect(saved()).toEqual(own);
                // Con mắt chỉ cất nó đi; mở lại đúng liên kết ấy thì vẫn chỉ có một.
                const last = () => ws.slots[0]!.indicators.at(-1)!;
                actions.updateIndicator(0, last().id, { hidden: true });
                expect(saved()).toEqual(own);
                actions.setTransient([newInstance('macd')]);
                expect(shown()).toEqual([...own, 'macd']);
                expect(last().hidden).toBeUndefined();
                actions.updateIndicator(0, last().id, { params: { fast: 10 } });
                expect(saved()).toEqual([...own, 'macd']);
                actions.setTransient([]);
                expect(shown()).toEqual([...own, 'macd']);
            },
            { storage },
        );
    });

    it('undoing the removal of a temporary indicator does not make it the user’s', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                const own = ws.slots[0]!.indicators.map((each) => each.defId);
                actions.setTransient([newInstance('rsi')]);
                const { removed } = actions.removeIndicator(0, ws.slots[0]!.indicators.at(-1)!.id)!;
                actions.setTransient([newInstance('macd')]);
                actions.setIndicators(0, [...ws.slots[0]!.indicators, removed]);
                expect(ws.slots[0]!.indicators.map((each) => each.defId)).toEqual([
                    ...own,
                    'macd',
                    'rsi',
                ]);
                const saved = readWorkspace(storage.data.get(WORKSPACE_KEY)!).slots[0]!.indicators;
                expect(saved.map((each) => each.defId)).toEqual(own);
                expect(actions.ownIndicators(0).map((each) => each.defId)).toEqual(own);
                actions.setTransient([]);
                expect(ws.slots[0]!.indicators.map((each) => each.defId)).toEqual(own);
            },
            { storage },
        );
    });

    it('a hidden one-per-chart indicator is shown for now, and stays hidden in the layout', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                const id = 'volume:volume';
                const volume = (list: readonly IndicatorInstance[]) =>
                    list.find((each) => each.defId === 'volume')!.hidden;
                const now = () => volume(ws.slots[0]!.indicators);
                const saved = () =>
                    volume(readWorkspace(storage.data.get(WORKSPACE_KEY)!).slots[0]!.indicators);
                actions.updateIndicator(0, id, { hidden: true });
                const { added, full } = actions.setTransient([newInstance('volume')]);
                expect([added.map((each) => each.defId), full, now()]).toEqual([
                    ['volume'],
                    false,
                    undefined,
                ]);
                actions.setTimeframe(0, '1W');
                expect(saved()).toBe(true);
                expect(volume(actions.ownIndicators(0))).toBe(true);
                actions.setTransient([]);
                expect(now()).toBe(true);
                // Người dùng tự bật lại, hay bấm "Giữ lại": từ đó là của họ.
                actions.updateIndicator(0, id, { hidden: undefined });
                expect([now(), saved()]).toEqual([undefined, undefined]);
                actions.updateIndicator(0, id, { hidden: true });
                actions.setTransient([newInstance('volume')]);
                actions.keepTransient();
                expect([now(), saved()]).toEqual([undefined, undefined]);
            },
            { storage },
        );
    });

    it('undoing a layout that replaced one with a volume shown for now leaves it hidden', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                const saved = () =>
                    readWorkspace(storage.data.get(WORKSPACE_KEY)!).slots[0]!.indicators;
                actions.updateIndicator(0, 'volume:volume', { hidden: true });
                const own = saved();
                actions.setTransient([newInstance('volume')]);
                const before = JSON.parse(JSON.stringify(ws)) as TerminalWorkspace;
                actions.replaceWorkspace(DEFAULT_WORKSPACE);
                expect(saved()).toEqual(DEFAULT_WORKSPACE.slots[0]!.indicators);
                actions.replaceWorkspace(before);
                expect(saved()).toEqual(own);
            },
            { storage },
        );
    });

    it('a temporary average gets a colour that no line on the chart has', () => {
        withStore(({ ws, actions }) => {
            const colours = () =>
                ws.slots[0]!.indicators.filter((each) => each.defId === 'sma').map(
                    (each) => each.plots?.['0']?.color,
                );
            const average = (length: number) => ({ ...newInstance('sma'), params: { length } });
            for (const { id } of [...ws.slots[0]!.indicators]) actions.removeIndicator(0, id);
            actions.setTransient([average(10)]);
            expect(colours()).toEqual([undefined]);
            actions.setIndicators(0, [quickInstance('ma20'), quickInstance('ma50')]);
            actions.setTransient([average(100), average(150)]);
            // SMA 20 xanh dương, SMA 50 tím.
            expect(colours()).toEqual([undefined, '#A78BFA', '#F472B6', '#2DD4BF']);
        });
    });

    it('picking a stock beside a coloured volume shown for now is not work that is lost', () => {
        const onUnsaved = vi.fn();
        const volume = {
            ...quickInstance('volume'),
            hidden: true as const,
            height: 0.3,
            colors: { up: '#112233' },
        };
        withStore(
            ({ actions }) => {
                actions.setTransient([newInstance('volume')]);
                actions.setSymbol(0, 'HPG');
                expect(onUnsaved).not.toHaveBeenCalled();
                actions.setTimeframe(0, '1W');
                expect(onUnsaved).toHaveBeenCalledOnce();
            },
            { onUnsaved, initial: setSlot(DEFAULT_WORKSPACE, 0, { indicators: [volume] }) },
        );
    });

    it('says once that the work on a chart that is not saved is lost', () => {
        const onUnsaved = vi.fn();
        withStore(
            ({ ws, actions }) => {
                actions.setSymbol(0, 'HPG');
                actions.setPanel({ open: true });
                actions.setSidebar({ collapsed: true });
                actions.setTools({ magnet: true });
                actions.setTransient([newInstance('rsi')]);
                actions.updateIndicator(0, ws.slots[0]!.indicators.at(-1)!.id, { hidden: true });
                expect(onUnsaved).not.toHaveBeenCalled();
                actions.setTimeframe(0, '1W');
                actions.addIndicator(0, 'macd');
                expect(onUnsaved).toHaveBeenCalledOnce();
            },
            { onUnsaved },
        );
    });

    it('a hidden indicator, or one with other inputs, does not stand in for the temporary one', () => {
        withStore(({ ws, actions }) => {
            const list = () => ws.slots[0]!.indicators;
            const added = () => list().filter((each) => each.defId === 'sma').length;
            for (const { id } of [...list()]) actions.removeIndicator(0, id);
            const mine = actions.addIndicator(0, 'sma');
            if (!mine.ok) throw new Error('not added');
            const show = () => actions.setTransient([newInstance('sma')]);
            show();
            expect(added()).toBe(1);
            actions.updateIndicator(0, mine.added.id, { params: { length: 50 } });
            show();
            expect(added()).toBe(2);
            actions.updateIndicator(0, mine.added.id, { params: { length: 20 }, hidden: true });
            show();
            expect(added()).toBe(2);
        });
    });

    it('a temporary indicator the user adds, or keeps, is saved once', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                const ids = (list: readonly { defId: string }[]) => list.map((each) => each.defId);
                const saved = () =>
                    ids(readWorkspace(storage.data.get(WORKSPACE_KEY)!).slots[0]!.indicators);
                for (const { id } of [...ws.slots[0]!.indicators]) actions.removeIndicator(0, id);
                actions.setTransient([newInstance('volume'), newInstance('rsi')]);
                expect(saved()).toEqual([]);
                // Khối lượng chỉ có một trên mỗi biểu đồ: vẫn thêm được, vì cái đang có là tạm.
                expect(actions.addIndicator(0, 'volume').ok).toBe(true);
                expect(saved()).toEqual(['volume']);
                actions.keepTransient();
                expect(saved()).toEqual(['volume', 'rsi']);
                expect(actions.setTransient([newInstance('rsi')])).toEqual({
                    added: [],
                    full: false,
                });
                expect(ids(ws.slots[0]!.indicators)).toEqual(['volume', 'rsi']);
            },
            { storage },
        );
    });

    it('inside another page the address stays as it is', () => {
        const replace = vi.spyOn(history, 'replaceState');
        withStore(({ actions }) => actions.setSymbol(0, 'VCB'), { address: false });
        expect(replace).not.toHaveBeenCalled();
    });

    it('a new symbol in the active slot moves the URL and the title', () => {
        const storage = memoryStorage();
        const replace = vi.spyOn(history, 'replaceState');
        withStore(
            ({ ws, actions }) => {
                actions.setSymbol(0, 'HPG');
                expect(ws.slots[0]!.symbol).toBe('HPG');
                expect(replace).toHaveBeenCalledWith(null, '', '/en/asset/HPG');
                expect(document.title).toMatch(/^HPG · /);
                expect(ws.recentSymbols[0]).toBe('HPG');
            },
            { storage, locale: 'en' },
        );
    });

    it('the page names the company as the symbol changes, and that title stays', () => {
        const { store, dispose } = open(memoryStorage(), DEFAULT_WORKSPACE, ({ ws }) =>
            createEffect(
                on(
                    () => ws.slots[ws.activeSlot]!.symbol,
                    (now) => (document.title = `${now} · Hoà Phát`),
                    { defer: true },
                ),
            ),
        );
        store.actions.setSymbol(0, 'HPG');
        expect(document.title).toBe('HPG · Hoà Phát');
        dispose();
    });

    it('a new symbol in another slot leaves the URL alone', () => {
        const replace = vi.spyOn(history, 'replaceState');
        withStore(({ ws, actions }) => {
            actions.setLayout('quad');
            actions.setSymbol(2, 'SSI');
            expect(ws.slots[2]!.symbol).toBe('SSI');
            expect(replace).not.toHaveBeenCalled();
        });
    });

    it('does not keep a drawer toggle (persist=false) in later writes', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setSidebar({ collapsed: true }, false);
                expect(ws.sidebar.collapsed).toBe(true);
                expect(storage.setItem).not.toHaveBeenCalled();
                actions.setUiScale(1.15);
                expect(storage.data.get(WORKSPACE_KEY)).toContain('"collapsed":false');
            },
            { storage },
        );
    });

    it('a persisted sidebar change does not save an earlier drawer toggle', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setSidebar({ collapsed: true }, false);
                actions.setSidebar({ width: 400 });
                expect(ws.sidebar).toMatchObject({ collapsed: true, width: 400 });
                const saved = JSON.parse(storage.data.get(WORKSPACE_KEY)!);
                expect(saved.sidebar).toMatchObject({ collapsed: false, width: 400 });
            },
            { storage },
        );
    });

    it('setTools merges and writes the workspace', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setTools({ magnet: true });
                expect(ws.tools).toEqual({ cursor: 'cross', magnet: true, stay: false });
                const saved = JSON.parse(storage.data.get(WORKSPACE_KEY)!);
                expect(saved.tools).toEqual({ cursor: 'cross', magnet: true, stay: false });
                actions.setTools({ cursor: 'eraser' });
                expect(ws.tools).toEqual({ cursor: 'eraser', magnet: true, stay: false });
            },
            { storage },
        );
    });

    it('does not mutate the initial workspace', () => {
        withStore(({ actions }) => actions.setSymbol(0, 'HPG'));
        expect(DEFAULT_WORKSPACE.slots[0]!.symbol).toBe('VNINDEX');
    });

    it('a v1 workspace is not rewritten by reading it', () => {
        const storage = memoryStorage();
        const v1 = JSON.stringify({
            version: 1,
            layout: 'two',
            slots: [{ symbol: 'FPT', quick: ['rsi14'] }],
        });
        storage.data.set(WORKSPACE_KEY, v1);
        withStore(
            ({ ws, actions }) => {
                expect(ws.slots[0]!.indicators).toEqual([quickInstance('rsi14')]);
                expect(storage.setItem).not.toHaveBeenCalled();
                expect(storage.data.get(WORKSPACE_KEY)).toBe(v1);
                actions.addIndicator(0, 'macd');
                const saved = JSON.parse(storage.data.get(WORKSPACE_KEY)!);
                expect(saved.version).toBe(4);
                expect(saved.layout).toBe('two');
                expect(saved.slots[0].quick).toBeUndefined();
                expect(
                    saved.slots[0].indicators.map((each: { defId: string }) => each.defId),
                ).toEqual(['rsi', 'macd']);
            },
            { storage, initial: readWorkspace(storage.getItem(WORKSPACE_KEY)) },
        );
    });

    it('addIndicator refuses the limit and a second volume', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                expect(actions.addIndicator(0, 'volume')).toEqual({ ok: false, reason: 'once' });
                expect(storage.setItem).not.toHaveBeenCalled();
                // Ô mặc định có Khối lượng và SMA 20: thêm được 10 nữa.
                for (let n = 0; n < 10; n++) expect(actions.addIndicator(0, 'ema').ok).toBe(true);
                expect(actions.addIndicator(0, 'rsi')).toEqual({ ok: false, reason: 'limit' });
                expect(ws.slots[0]!.indicators).toHaveLength(12);
                expect(storage.setItem).toHaveBeenCalledTimes(10);
                const added = actions.addIndicator(1, 'vpvr');
                expect(added.ok).toBe(true);
                expect(ws.slots[1]!.indicators.at(-1)!.id).toBe(added.ok && added.added.id);
                // Ô không tồn tại: từ chối, không ghi.
                const writes = storage.setItem.mock.calls.length;
                expect(actions.addIndicator(9, 'rsi').ok).toBe(false);
                expect(storage.setItem).toHaveBeenCalledTimes(writes);
            },
            { storage },
        );
    });

    it('removeIndicator returns what it removed and where', () => {
        withStore(({ ws, actions }) => {
            expect(actions.removeIndicator(0, 'sma:ma20')).toEqual({
                removed: quickInstance('ma20'),
                at: 1,
            });
            expect(ws.slots[0]!.indicators).toEqual([quickInstance('volume')]);
            expect(actions.removeIndicator(0, 'sma:ma20')).toBeNull();
            expect(actions.removeIndicator(9, 'volume:volume')).toBeNull();
        });
    });

    it('upgradeIndicator swaps the version in place and saves it', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                const added = actions.addIndicator(0, 'lib:42');
                const id = added.ok ? added.added.id : '';
                actions.updateIndicator(0, id, { params: { length: 9 }, pane: 'own' });
                actions.addIndicator(0, 'rsi');

                const next = actions.upgradeIndicator(0, id, 43)!;
                expect(next).toMatchObject({
                    defId: 'lib:43',
                    params: { length: 9 },
                    pane: 'own',
                });
                expect(ws.slots[0]!.indicators.map((each) => each.defId)).toEqual([
                    'volume',
                    'sma',
                    'lib:43',
                    'rsi',
                ]);
                expect(ws.slots[0]!.indicators[2]).toEqual(next);
                expect(
                    readWorkspace(storage.data.get(WORKSPACE_KEY)!).slots[0]!.indicators,
                ).toEqual(ws.slots[0]!.indicators);

                // Phiên bản đã đi mất, ô không có, hay số phiên bản không đúng: không đổi gì.
                expect(actions.upgradeIndicator(0, id, 44)).toBeNull();
                expect(actions.upgradeIndicator(9, next.id, 44)).toBeNull();
                expect(actions.upgradeIndicator(0, next.id, 0)).toBeNull();
                // Cùng phiên bản, chỉ báo dựng sẵn hay bản nháp: không phải lên bản mới.
                expect(actions.upgradeIndicator(0, next.id, 43)).toBeNull();
                expect(actions.upgradeIndicator(0, 'sma:ma20', 44)).toBeNull();
                const draft = actions.addIndicator(0, 'custom:a');
                expect(actions.upgradeIndicator(0, draft.ok ? draft.added.id : '', 44)).toBeNull();
                expect(ws.slots[0]!.indicators[2]).toEqual(next);
            },
            { storage },
        );
    });

    it('an input with an awkward name keeps its setting through the store and a reload', () => {
        const storage = memoryStorage();
        const params = { toString: 5, valueOf: 6, [`n${'x'.repeat(200)}`]: 7 };
        withStore(
            ({ ws, actions }) => {
                const added = actions.addIndicator(0, 'lib:42');
                actions.updateIndicator(0, added.ok ? added.added.id : '', { params });
                expect({ ...ws.slots[0]!.indicators[2]!.params }).toEqual(params);
                const stored = readWorkspace(storage.data.get(WORKSPACE_KEY)!);
                expect(stored.slots[0]!.indicators[2]!.params).toEqual(params);
            },
            { storage },
        );
    });

    it('updateIndicator patches one instance; setIndicators fits the list', () => {
        withStore(({ ws, actions }) => {
            actions.updateIndicator(0, 'sma:ma20', { params: { length: 50 }, hidden: true });
            expect(ws.slots[0]!.indicators[1]).toEqual({
                id: 'sma:ma20',
                defId: 'sma',
                params: { length: 50 },
                hidden: true,
            });
            // `undefined` xoá trường (nút "Về mặc định").
            actions.updateIndicator(0, 'sma:ma20', { hidden: undefined });
            expect(ws.slots[0]!.indicators[1]).toEqual({
                id: 'sma:ma20',
                defId: 'sma',
                params: { length: 50 },
            });
            actions.setIndicators(2, [
                { id: 'volume:a', defId: 'volume' },
                { id: 'volume:b', defId: 'volume' },
                { id: 'rsi:c', defId: 'rsi' },
            ]);
            expect(ws.slots[2]!.indicators.map((each) => each.id)).toEqual(['volume:a', 'rsi:c']);
        });
    });

    it('moveIndicator swaps own panes only', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setIndicators(0, [
                    { id: 'rsi:a', defId: 'rsi' },
                    { id: 'sma:b', defId: 'sma' },
                    { id: 'macd:h', defId: 'macd', hidden: true },
                    { id: 'volume:v', defId: 'volume' },
                    // Vol MA vẽ trong khung Khối lượng: không có khung riêng.
                    { id: 'volumeMa:m', defId: 'volumeMa' },
                    { id: 'cci:e', defId: 'cci' },
                ]);
                const ids = () => ws.slots[0]!.indicators.map((each) => each.id.split(':')[1]);
                const writes = () => storage.setItem.mock.calls.length;
                const before = writes();

                actions.moveIndicator(0, 'cci:e', -1);
                expect(ids()).toEqual(['a', 'b', 'h', 'e', 'm', 'v']);
                actions.moveIndicator(0, 'rsi:a', 1);
                expect(ids()).toEqual(['e', 'b', 'h', 'a', 'm', 'v']);
                expect(writes()).toBe(before + 2);

                // Đầu, cuối, hay phiên bản không có khung riêng: không đổi gì, không ghi.
                actions.moveIndicator(0, 'cci:e', -1);
                actions.moveIndicator(0, 'volume:v', 1);
                actions.moveIndicator(0, 'sma:b', 1);
                actions.moveIndicator(0, 'macd:h', -1);
                expect(ids()).toEqual(['e', 'b', 'h', 'a', 'm', 'v']);
                expect(writes()).toBe(before + 2);
            },
            { storage },
        );
    });

    it('setIndicatorHeights writes once', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setIndicators(0, [
                    { id: 'volume:v', defId: 'volume' },
                    { id: 'rsi:a', defId: 'rsi', height: 0.2 },
                    { id: 'sma:b', defId: 'sma' },
                ]);
                storage.setItem.mockClear();
                actions.setIndicatorHeights(0, { 'volume:v': 0.12, 'rsi:a': 0.31, 'nope:x': 0.5 });
                expect(storage.setItem).toHaveBeenCalledOnce();
                expect(ws.slots[0]!.indicators).toEqual([
                    { id: 'volume:v', defId: 'volume', height: 0.12 },
                    { id: 'rsi:a', defId: 'rsi', height: 0.31 },
                    { id: 'sma:b', defId: 'sma' },
                ]);
                // Tỉ lệ ngoài miền lưu được (0,05–0,9) thì kẹp, kẻo lần đọc sau bỏ nó.
                actions.setIndicatorHeights(0, { 'rsi:a': 0.97 });
                expect(ws.slots[0]!.indicators[1]!.height).toBe(0.9);
                // Tỉ lệ không hữu hạn bị bỏ, không ghi.
                storage.setItem.mockClear();
                actions.setIndicatorHeights(0, { 'rsi:a': Number.NaN, 'volume:v': Infinity });
                expect(storage.setItem).not.toHaveBeenCalled();
                expect(ws.slots[0]!.indicators[1]!.height).toBe(0.9);
            },
            { storage },
        );
    });

    it('a v2 workspace is not rewritten by reading it', () => {
        const storage = memoryStorage();
        const v2 = JSON.stringify({ version: 2, layout: 'two', slots: [{ symbol: 'FPT' }] });
        storage.data.set(WORKSPACE_KEY, v2);
        withStore(
            ({ ws, actions }) => {
                expect(ws.version).toBe(4);
                expect(ws.slots[0]!.chartType).toBe('regular');
                expect(storage.setItem).not.toHaveBeenCalled();
                expect(storage.data.get(WORKSPACE_KEY)).toBe(v2);
                actions.setLayout('quad');
                expect(JSON.parse(storage.data.get(WORKSPACE_KEY)!).version).toBe(4);
            },
            { storage, initial: readWorkspace(storage.getItem(WORKSPACE_KEY)) },
        );
    });

    it('a layout of a newer version is never overwritten, and that is said once', () => {
        const storage = memoryStorage();
        const newer = '{"version":9,"layout":"quad"}';
        const onSaveError = vi.fn();
        withStore(
            ({ actions }) => {
                actions.setLayout('two');
                // Tab chạy bản mới hơn ghi sau khi trang này đã mở.
                storage.data.set(WORKSPACE_KEY, newer);
                actions.setLayout('quad');
                actions.setLayout('three');
            },
            { storage, onSaveError },
        );
        expect(storage.data.get(WORKSPACE_KEY)).toBe(newer);
        expect(onSaveError.mock.calls).toEqual([['newer']]);
    });

    it('says once when saving starts to fail, and again after it worked in between', () => {
        const storage = memoryStorage();
        const onSaveError = vi.fn();
        const full = () => {
            throw new Error('QuotaExceededError');
        };
        withStore(
            ({ actions }) => {
                storage.setItem.mockImplementation(full);
                actions.setLayout('two');
                actions.setLayout('quad');
                expect(onSaveError.mock.calls).toEqual([['failed']]);
                storage.setItem.mockImplementation((k, v) => void storage.data.set(k, v));
                actions.setLayout('three');
                storage.setItem.mockImplementation(full);
                actions.setLayout('six');
                expect(onSaveError).toHaveBeenCalledTimes(2);
            },
            { storage, onSaveError },
        );
    });

    it('a nested change to one slot leaves the other slots alone', () => {
        for (const initial of [DEFAULT_WORKSPACE, readWorkspace('{"version":2}')]) {
            const storage = memoryStorage();
            withStore(
                ({ ws, actions }) => {
                    const params = ws.slots[0]!.chartTypeParams;
                    actions.setSlot(0, {
                        chartTypeParams: { ...params, renkoBox: { kind: 'atr', value: 20 } },
                        scale: { ...ws.slots[0]!.scale, mode: 'logarithmic' },
                    });
                    expect(ws.slots[0]!.chartTypeParams.renkoBox.value).toBe(20);
                    expect(ws.slots[1]!.chartTypeParams.renkoBox.value).toBe(14);
                    expect(ws.slots[1]!.scale.mode).toBe('linear');
                    const saved = JSON.parse(storage.data.get(WORKSPACE_KEY)!);
                    expect(saved.slots[1].chartTypeParams.renkoBox.value).toBe(14);
                    expect(saved.slots[1].scale.mode).toBe('linear');
                    expect(DEFAULT_CHART_TYPE_PARAMS.renkoBox.value).toBe(14);
                },
                { storage, initial },
            );
        }
    });

    it('a change that changes nothing writes nothing', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setChartSettings({ upColor: '#00ff00' });
                actions.setPanel({ height: 300 });
                storage.setItem.mockClear();
                actions.setChartSettings({ upColor: '#00ff00' });
                actions.setChartSettings({ upColor: 'red' });
                actions.setPanel({ height: 300 });
                actions.setTimeframe(0, '3d');
                expect(storage.setItem).not.toHaveBeenCalled();
                expect(ws.chartSettings).toEqual({ upColor: '#00ff00' });
                expect(ws.slots[0]!.timeframe).toBe('1D');
                // Đóng tạm rồi đóng thật: màn hình không đổi, bản lưu đổi thì vẫn ghi.
                actions.setPanel({ open: true });
                actions.setPanel({ open: false }, false);
                storage.setItem.mockClear();
                actions.setPanel({ open: false });
                expect(storage.setItem).toHaveBeenCalledOnce();
                expect(JSON.parse(storage.data.get(WORKSPACE_KEY)!).panel.open).toBe(false);
            },
            { storage },
        );
    });

    it('addComparison returns false when refused and writes nothing', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                expect(actions.addComparison(0, 'HPG')).toBe(true);
                expect(ws.slots[0]!.compare).toEqual([{ symbol: 'HPG' }]);
                expect(ws.slots[0]!.scale.mode).toBe('percentage');
                storage.setItem.mockClear();
                expect(actions.addComparison(0, 'HPG')).toBe(false);
                expect(actions.addComparison(0, '<script>')).toBe(false);
                expect(actions.addComparison(9, 'VCB')).toBe(false);
                expect(storage.setItem).not.toHaveBeenCalled();
                actions.toggleComparisonHidden(0, 'HPG');
                expect(ws.slots[0]!.compare).toEqual([{ symbol: 'HPG', hidden: true }]);
                actions.removeComparison(0, 'HPG');
                expect(ws.slots[0]!.compare).toEqual([]);
                expect(ws.slots[0]!.scale.mode).toBe('linear');
                expect(storage.setItem).toHaveBeenCalledTimes(2);
            },
            { storage },
        );
    });

    it('removing a comparison says so, and undo brings it back hidden as it was', () => {
        withStore(({ ws, actions }) => {
            actions.addComparison(0, 'HPG');
            actions.toggleComparisonHidden(0, 'HPG');
            const push = vi.fn();
            const list = () => ws.slots[0]!.compare;
            removeComparisonWithUndo(actions, { push }, 0, 'HPG', list);
            expect(ws.slots[0]!.compare).toEqual([]);
            expect(push).toHaveBeenCalledWith(
                'compare.removed',
                { symbol: 'HPG' },
                expect.objectContaining({ labelKey: 'toast.undo' }),
            );
            push.mock.lastCall![2].run();
            expect(ws.slots[0]!.compare).toEqual([{ symbol: 'HPG', hidden: true }]);
            expect(ws.slots[0]!.scale.mode).toBe('percentage');
        });
    });

    it('undo puts a removed comparison back at its old place; a full list says so', () => {
        withStore(({ ws, actions }) => {
            for (const symbol of ['A1', 'A2', 'A3']) actions.addComparison(0, symbol);
            const push = vi.fn();
            const list = () => ws.slots[0]!.compare;
            removeComparisonWithUndo(actions, { push }, 0, 'A2', list);
            push.mock.lastCall![2].run();
            expect(ws.slots[0]!.compare.map((e) => e.symbol)).toEqual(['A1', 'A2', 'A3']);

            removeComparisonWithUndo(actions, { push }, 0, 'A2', list);
            const undo = push.mock.lastCall![2].run;
            for (const symbol of ['B1', 'B2', 'B3']) actions.addComparison(0, symbol);
            undo();
            expect(ws.slots[0]!.compare.map((e) => e.symbol)).toEqual([
                'A1',
                'A3',
                'B1',
                'B2',
                'B3',
            ]);
            expect(push).toHaveBeenLastCalledWith('compare.full');
        });
    });

    it('replaceWorkspace commits once', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                const next = {
                    ...DEFAULT_WORKSPACE,
                    layout: 'two' as const,
                    slots: DEFAULT_WORKSPACE.slots.map((slot, i) =>
                        i === 1 ? { ...slot, symbol: 'SSI', timeframe: '3D' } : slot,
                    ),
                };
                actions.replaceWorkspace(next);
                const writes = storage.setItem.mock.calls.filter(([k]) => k === WORKSPACE_KEY);
                expect(writes).toHaveLength(1);
                expect(readWorkspace(writes[0]![1])).toEqual(next);
                expect(ws.layout).toBe('two');
                expect(ws.slots[1]).toMatchObject({ symbol: 'SSI', timeframe: '3D' });
            },
            { storage },
        );
    });

    it('chart settings and panel go through the store', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setChartSettings({ upColor: '#00ff00' });
                expect(ws.chartSettings).toEqual({ upColor: '#00ff00' });
                actions.resetChartSettings();
                expect(ws.chartSettings).toEqual({});
                actions.setPanel({ open: true, height: 300 });
                // Đóng mà không lưu: bản ghi vẫn giữ trạng thái đã lưu trước đó.
                actions.setPanel({ open: false }, false);
                expect(ws.panel).toEqual({ open: false, height: 300, tab: 'data' });
                const saved = JSON.parse(storage.data.get(WORKSPACE_KEY)!);
                expect(saved.panel).toEqual({ open: true, height: 300, tab: 'data' });
                actions.setSlot(0, { chartType: 'renko', realPrices: false });
                expect(ws.slots[0]).toMatchObject({ chartType: 'renko', realPrices: false });
            },
            { storage },
        );
    });

    describe('another page wrote the workspace', () => {
        const rsi = { id: 'rsi:a', defId: 'rsi' } as const;
        /** Trang kia: bốn ô, ô đầu đang xem HPG với chỉ báo khác, thanh bên ở tin tức. */
        const theirs: TerminalWorkspace = {
            ...setSlot(setLayout(DEFAULT_WORKSPACE, 'quad'), 0, { indicators: [rsi] }),
            favouriteSymbols: ['HPG'],
            sidebar: { collapsed: false, width: 400, page: 'news' },
        };

        it('is taken over without a write; the symbol, the address and the title stay', () => {
            const storage = memoryStorage();
            const { store, dispose } = open(storage);
            store.actions.setSymbol(0, 'FPT');
            const title = document.title;
            // Màn hẹp: thanh bên là ngăn kéo, trang khác không mở nó hộ được.
            otherTab(storage, theirs);
            expect(store.ws.sidebar).toEqual(DEFAULT_WORKSPACE.sidebar);
            vi.stubGlobal('matchMedia', () => ({ matches: false }));
            // Bản đã lưu của thanh bên giờ là của trang kia; mở đúng nó rồi mới tới lượt sau.
            store.actions.setSidebar(theirs.sidebar);
            const replace = vi.spyOn(history, 'replaceState');
            storage.setItem.mockClear();
            otherTab(storage, { ...theirs, sidebar: { ...theirs.sidebar, page: 'peers' } });
            expect(store.ws).toMatchObject({ layout: 'quad', favouriteSymbols: ['HPG'] });
            expect(store.ws.sidebar).toEqual({ ...theirs.sidebar, page: 'peers' });
            expect(store.ws.slots[0]).toMatchObject({ symbol: 'FPT', indicators: [rsi] });
            expect(storage.setItem).toHaveBeenCalledTimes(1); // chính trang kia
            expect(replace).not.toHaveBeenCalled();
            expect(document.title).toBe(title);
            // Lần sửa sau ở đây giữ cả phần của trang kia.
            store.actions.setTimeframe(0, '1W');
            const saved = readWorkspace(storage.data.get(WORKSPACE_KEY)!);
            expect(saved).toMatchObject({ layout: 'quad', favouriteSymbols: ['HPG'] });
            expect(saved.slots[0]).toMatchObject({ timeframe: '1W', indicators: [rsi] });
            dispose();
            otherTab(storage, DEFAULT_WORKSPACE);
            expect(store.ws.layout).toBe('quad');
        });

        it('is read when the page comes back from the back-forward cache', () => {
            const storage = memoryStorage();
            const { store, dispose } = open(storage);
            storage.setItem(WORKSPACE_KEY, JSON.stringify(theirs));
            const show = (persisted: boolean) =>
                window.dispatchEvent(
                    Object.assign(new Event('pageshow'), { persisted }) as PageTransitionEvent,
                );
            show(false);
            expect(store.ws.layout).toBe('single');
            show(true);
            expect(store.ws.layout).toBe('quad');
            dispose();
        });

        it('is left alone when unreadable, removed, or announced by the account sync', () => {
            const storage = memoryStorage();
            const { store, dispose } = open(storage);
            otherTab(storage, 'x{');
            otherTab(storage, '{"version":9,"layout":"quad"}');
            otherTab(storage, theirs, false);
            storage.data.delete(WORKSPACE_KEY);
            const gone = new StorageEvent('storage', { key: WORKSPACE_KEY, newValue: null });
            Object.defineProperty(gone, 'isTrusted', { value: true });
            window.dispatchEvent(gone);
            expect(store.ws).toEqual(DEFAULT_WORKSPACE);
            dispose();
        });

        it('two pages that write at once both end up with the last one', () => {
            const storage = memoryStorage();
            const { store, dispose } = open(storage);
            const { data } = storage;
            // Trang này ghi sau, rồi lời báo về lần ghi trước của trang kia mới tới.
            store.actions.setTimeframe(0, '1M');
            const ours = data.get(WORKSPACE_KEY)!;
            const late = new StorageEvent('storage', {
                key: WORKSPACE_KEY,
                newValue: JSON.stringify(theirs),
            });
            Object.defineProperty(late, 'isTrusted', { value: true });
            window.dispatchEvent(late);
            expect(store.ws.layout).toBe('single');
            store.actions.setUiScale(1.3);
            expect(readWorkspace(data.get(WORKSPACE_KEY)!).slots[0]!.timeframe).toBe('1M');
            expect(ours).not.toBe(data.get(WORKSPACE_KEY));
            dispose();
        });

        it('a page of the previous site does not undo the choice of the watchlist', () => {
            const storage = memoryStorage();
            vi.stubGlobal('matchMedia', () => ({ matches: false }));
            const { store, dispose } = open(storage);
            store.actions.setSidebar({ page: 'watchlist', collapsed: false });
            const old = {
                ...theirs,
                version: 3,
                sidebar: { ...theirs.sidebar, page: 'watchlist' },
            };
            otherTab(storage, JSON.stringify(old));
            expect(store.ws).toMatchObject({ layout: 'quad', sidebar: { page: 'watchlist' } });
            dispose();
        });

        it('keeps a hidden volume in sight while it is shown for now, until the other page shows it', () => {
            const storage = memoryStorage();
            const { store, dispose } = open(storage);
            const volume = { id: 'volume:volume', defId: 'volume' as const };
            const hidden = setSlot(theirs, 0, { indicators: [{ ...volume, hidden: true }] });
            store.actions.updateIndicator(0, volume.id, { hidden: true });
            store.actions.setTransient([newInstance('volume')]);
            otherTab(storage, hidden);
            const saved = () =>
                readWorkspace(storage.data.get(WORKSPACE_KEY)!).slots[0]!.indicators;
            const [shown] = store.ws.slots[0]!.indicators;
            expect([shown!.defId, shown!.hidden]).toEqual(['volume', undefined]);
            store.actions.setUiScale(1.3);
            expect(saved()).toEqual([{ ...volume, hidden: true }]);
            otherTab(storage, setSlot(theirs, 0, { indicators: [volume] }));
            store.actions.setUiScale(1.15);
            expect(saved()).toEqual([volume]);
            dispose();
        });

        it('leaves a cell in replay as it is, and what is shown only for now', () => {
            const storage = memoryStorage();
            const { store, dispose } = open(
                storage,
                setLayout(DEFAULT_WORKSPACE, 'two'),
                undefined,
                (index) => index === 1,
            );
            store.actions.setTransient([newInstance('macd')]);
            store.actions.setPanel({ open: true }, false);
            otherTab(storage, setSlot(theirs, 1, { chartType: 'renko' }));
            expect(store.ws.layout).toBe('two');
            expect(store.ws.slots[1]).toEqual(DEFAULT_WORKSPACE.slots[1]);
            expect(store.ws.slots[0]!.indicators.map((each) => each.defId)).toEqual([
                'rsi',
                'macd',
            ]);
            expect(store.ws.panel.open).toBe(true);
            // Lần ghi sau không mang theo thứ hiện tạm.
            store.actions.setUiScale(1.3);
            const saved = readWorkspace(storage.data.get(WORKSPACE_KEY)!);
            expect(saved.slots[0]!.indicators).toEqual([rsi]);
            expect(saved.panel.open).toBe(false);
            dispose();
        });
    });

    it('runs every action without storage', () => {
        withStore(({ ws, actions }) => {
            expect(() => {
                actions.setLayout('eight');
                actions.focusSlot(3);
                actions.setSymbol(3, 'FPT');
                actions.setTimeframe(3, '1W');
                actions.setSlot(3, { seriesType: 'line', range: '1Y' });
                actions.removeIndicator(3, 'sma:ma20');
                actions.setSync('symbol', true);
                actions.toggleMaximize(3);
                actions.setUiScale(1.3);
                actions.setSidebar({ page: 'news' });
                actions.toggleFavourite('FPT');
            }).not.toThrow();
            expect(ws.activeSlot).toBe(3);
            expect(ws.maximizedSlot).toBe(3);
            expect(ws.slots[3]).toMatchObject({
                symbol: 'FPT',
                timeframe: '1W',
                seriesType: 'line',
                range: '1Y',
            });
            expect(ws.slots[3]!.indicators.map((each) => each.id)).toEqual(['volume:volume']);
            expect(ws.favouriteSymbols).toEqual(['FPT']);
        });
    });
});
