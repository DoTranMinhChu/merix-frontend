/**
 * `IDrawings` giả tối thiểu cho test: chỉ những gì phần gắn tài liệu và giao diện vẽ cần, không
 * canvas, không lịch sử hoàn tác. `edit` giả một thao tác của người dùng (thêm hay thay hình).
 * Chỉ test import file này.
 */
import type { Drawing, IDrawings } from '@merix/chart';

type DrawingContext = NonNullable<Parameters<IDrawings['setContext']>[0]>;

export type FakeDrawings = Pick<
    IDrawings,
    | 'all'
    | 'replaceAll'
    | 'onChange'
    | 'select'
    | 'selectedId'
    | 'highlight'
    | 'cancel'
    | 'setContext'
    | 'appliesTo'
> & {
    /** Người dùng thêm hình, hay sửa hình cùng id. */
    edit(drawing: Drawing): void;
    context(): DrawingContext | null;
    /** Số lần `replaceAll` và `cancel` được gọi. */
    readonly calls: { replaceAll: number; cancel: number };
};

export function fakeDrawings(initial: readonly Drawing[] = []): FakeDrawings {
    let drawings = [...initial];
    let selected: string | null = null;
    let context: DrawingContext | null = null;
    const listeners = new Set<() => void>();
    const emit = () => {
        for (const cb of listeners) cb();
    };
    const calls = { replaceAll: 0, cancel: 0 };
    return {
        calls,
        all: () => drawings,
        replaceAll(next) {
            calls.replaceAll++;
            drawings = next.map((d) => ({ ...d, anchors: [...d.anchors] }));
            if (selected !== null && !drawings.some((d) => d.id === selected)) selected = null;
            emit();
        },
        onChange(cb) {
            listeners.add(cb);
            return () => void listeners.delete(cb);
        },
        select(id) {
            selected = id;
            emit();
        },
        selectedId: () => selected,
        highlight: () => emit(),
        cancel() {
            calls.cancel++;
        },
        setContext(next) {
            context = next;
        },
        context: () => context,
        appliesTo: (d, c) =>
            (!d.symbols?.length || d.symbols.includes(c.symbol)) &&
            (!d.timeframes?.length || d.timeframes.includes(c.timeframe)),
        edit(drawing) {
            const i = drawings.findIndex((d) => d.id === drawing.id);
            drawings = i < 0 ? [...drawings, drawing] : drawings.with(i, drawing);
            emit();
        },
    };
}
