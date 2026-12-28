/**
 * `IDrawings` giả cho test: đủ mọi hàm của engine nhưng không canvas, không con trỏ. Mỗi thao tác
 * sửa hình là một bước hoàn tác (chụp cả bộ); `replaceAll` xoá lịch sử như engine. `edit` giả một
 * thao tác của người dùng trên biểu đồ (thêm hay thay hình). Chỉ test import file này.
 */
import type { Drawing, DrawingKind, DrawingPatch, IDrawings, MagnetStrength } from '@merix/chart';

type DrawingContext = NonNullable<Parameters<IDrawings['setContext']>[0]>;

export type FakeDrawings = IDrawings & {
    /** Người dùng thêm hình, hay sửa hình cùng id. */
    edit(drawing: Drawing): void;
    context(): DrawingContext | null;
    /** Giá trị sau cùng của `setInteractive`. */
    interactive(): boolean;
    /** Số lần `replaceAll` và `cancel` được gọi. */
    readonly calls: { replaceAll: number; cancel: number };
};

const copy = (d: Drawing): Drawing => ({ ...d, anchors: [...d.anchors] });

export function fakeDrawings(initial: readonly Drawing[] = []): FakeDrawings {
    let drawings: readonly Drawing[] = initial.map(copy);
    let selection: string[] = [];
    let context: DrawingContext | null = null;
    let tool: DrawingKind | null = null;
    let stay = false;
    let magnet: MagnetStrength = 'off';
    let interactive = true;
    let highlighted: string | null = null;
    let pasted = 0;
    let past: (readonly Drawing[])[] = [];
    let future: (readonly Drawing[])[] = [];
    const listeners = new Set<() => void>();
    const emit = () => {
        for (const cb of listeners) cb();
    };
    const calls = { replaceAll: 0, cancel: 0 };

    /** Một bước hoàn tác: bỏ qua nếu không đổi gì. */
    const commit = (next: readonly Drawing[]) => {
        if (next.length === drawings.length && next.every((d, i) => d === drawings[i])) return;
        past.push(drawings);
        future = [];
        drawings = next;
        selection = selection.filter((id) => next.some((d) => d.id === id));
        emit();
    };
    const patchAll = (ids: readonly string[], patch: DrawingPatch) =>
        commit(
            drawings.map((d) =>
                ids.includes(d.id) ? { ...d, ...patch, style: { ...d.style, ...patch.style } } : d,
            ),
        );
    const appliesTo = (d: Drawing, c: DrawingContext) =>
        (!d.symbols?.length || d.symbols.includes(c.symbol)) &&
        (!d.timeframes?.length || d.timeframes.includes(c.timeframe));
    const here = () => (context ? drawings.filter((d) => appliesTo(d, context!)) : drawings);
    const withGroup = (id: string) => {
        const g = drawings.find((d) => d.id === id)?.groupId;
        const rest = g ? drawings.filter((d) => d.groupId === g && d.id !== id) : [];
        return [...rest.map((d) => d.id), id];
    };
    const move = (id: string, front: boolean) => {
        const d = drawings.find((x) => x.id === id);
        if (!d) return;
        const rest = drawings.filter((x) => x !== d);
        commit(front ? [...rest, d] : [d, ...rest]);
    };
    const step = (from: (readonly Drawing[])[], to: (readonly Drawing[])[]) => {
        const prev = from.pop();
        if (!prev) return;
        to.push(drawings);
        drawings = prev;
        emit();
    };

    return {
        calls,
        activate(kind) {
            tool = kind;
        },
        active: () => tool,
        cancel() {
            calls.cancel++;
            tool = null;
        },
        finishCreate: () => false,
        setStayInDrawingMode(on) {
            stay = on;
        },
        stayInDrawingMode: () => stay,
        setInteractive(on) {
            interactive = on;
            if (!on) tool = null;
        },
        interactive: () => interactive,
        setMagnet(on) {
            magnet = on ? 'weak' : 'off';
        },
        magnet: () => magnet !== 'off',
        setMagnetStrength(strength) {
            magnet = strength;
        },
        magnetStrength: () => magnet,
        all: () => drawings,
        replaceAll(next) {
            calls.replaceAll++;
            drawings = next.map(copy);
            selection = selection.filter((id) => drawings.some((d) => d.id === id));
            past = [];
            future = [];
            emit();
        },
        get: (id) => drawings.find((d) => d.id === id),
        // Như engine: chọn một thành viên là chọn cả nhóm; hình được bấm đứng cuối (`selectedId`).
        select(id) {
            selection = id === null ? [] : withGroup(id);
            emit();
        },
        selectedId: () => selection.at(-1) ?? null,
        selectedIds: () => selection,
        addToSelection(id) {
            const add = withGroup(id);
            selection = [...selection.filter((x) => !add.includes(x)), ...add];
            emit();
        },
        removeFromSelection(id) {
            const drop = withGroup(id);
            selection = selection.filter((x) => !drop.includes(x));
            emit();
        },
        selectWithin(matches) {
            selection = drawings.filter(matches).map((d) => d.id);
            emit();
        },
        bringToFront: (id) => move(id, true),
        sendToBack: (id) => move(id, false),
        group(ids) {
            const groupId = `g-${ids.join('+')}`;
            commit(drawings.map((d) => (ids.includes(d.id) ? { ...d, groupId } : d)));
        },
        ungroup(id) {
            const g = drawings.find((d) => d.id === id)?.groupId;
            if (g)
                commit(drawings.map((d) => (d.groupId === g ? { ...d, groupId: undefined } : d)));
        },
        copySelected: () => drawings.filter((d) => selection.includes(d.id)).map(copy),
        paste: (list) =>
            commit([...drawings, ...list.map((d) => ({ ...copy(d), id: `${d.id}-p${++pasted}` }))]),
        appliesTo,
        setContext(next) {
            context = next;
        },
        context: () => context,
        here,
        drawingAt: () => null,
        placement: () => null,
        hoveredId: () => null,
        highlight(id) {
            highlighted = id;
            emit();
        },
        highlightedId: () => highlighted,
        update: (id, patch) => patchAll([id], patch),
        updateMany: (ids, patch) => patchAll(ids, patch),
        setLevels: (id, levels) =>
            commit(
                drawings.map((d) =>
                    d.id !== id
                        ? d
                        : levels === null
                          ? { ...d, levels: undefined }
                          : { ...d, levels },
                ),
            ),
        remove: (id) => commit(drawings.filter((d) => d.id !== id)),
        // Như engine: chỉ lấy lại khi bước mới nhất là bước thêm đúng hình ấy.
        takeBack(id) {
            const prev = past.at(-1);
            if (
                !prev ||
                future.length > 0 ||
                prev.some((d) => d.id === id) ||
                !drawings.some((d) => d.id === id)
            )
                return false;
            past.pop();
            drawings = prev;
            selection = selection.filter((x) => x !== id);
            emit();
            return true;
        },
        deleteSelected: () => commit(drawings.filter((d) => d.locked || !selection.includes(d.id))),
        // Như engine: nhân bản một hình, hình được chọn sau cùng.
        duplicate() {
            const d = drawings.find((x) => x.id === selection.at(-1));
            if (d) commit([...drawings, { ...copy(d), id: `${d.id}-p${++pasted}` }]);
        },
        lockAll: () =>
            patchAll(
                here().map((d) => d.id),
                { locked: true },
            ),
        unlockAll: () =>
            patchAll(
                here().map((d) => d.id),
                { locked: false },
            ),
        hideAll: () =>
            patchAll(
                here().map((d) => d.id),
                { visible: false },
            ),
        showAll: () =>
            patchAll(
                here().map((d) => d.id),
                { visible: true },
            ),
        clear: () => {
            const gone = new Set(here());
            commit(drawings.filter((d) => !gone.has(d)));
        },
        undo: () => step(past, future),
        redo: () => step(future, past),
        canUndo: () => past.length > 0,
        canRedo: () => future.length > 0,
        onChange(cb) {
            listeners.add(cb);
            return () => void listeners.delete(cb);
        },
        bounds: () => null,
        points: () => [],
        edit(drawing) {
            const i = drawings.findIndex((d) => d.id === drawing.id);
            commit(i < 0 ? [...drawings, drawing] : drawings.with(i, drawing));
        },
    };
}
