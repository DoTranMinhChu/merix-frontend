import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    DrawingStore,
    InvalidDrawingError,
    anchorCountFor,
    type DrawingKind,
} from '../src/drawings/store.js';
import type { DrawingAnchor } from '../src/drawings/types.js';

function anchors(count: number): DrawingAnchor[] {
    return Array.from({ length: count }, (_value, i) => ({
        time: 1_000 + i * 60_000,
        price: 1_200 + i * 5,
    }));
}

describe('DrawingStore', () => {
    let store: DrawingStore;

    beforeEach(() => {
        store = new DrawingStore();
    });

    describe('adding', () => {
        it('assigns a stable id', () => {
            const first = store.add({ kind: 'trendline', anchors: anchors(2) });
            const second = store.add({ kind: 'trendline', anchors: anchors(2) });
            expect(first.id).not.toBe(second.id);
            expect(store.get(first.id)?.id).toBe(first.id);
        });

        it('stores anchors in data coordinates, exactly as given', () => {
            const given = anchors(2);
            const drawing = store.add({ kind: 'trendline', anchors: given });
            expect(drawing.anchors).toEqual(given);
        });

        it('defaults to visible and unlocked', () => {
            const drawing = store.add({ kind: 'horizontal', anchors: anchors(1) });
            expect(drawing.visible).toBe(true);
            expect(drawing.locked).toBe(false);
        });

        it('preserves insertion order, so later drawings render on top', () => {
            const first = store.add({ kind: 'horizontal', anchors: anchors(1) });
            const second = store.add({ kind: 'horizontal', anchors: anchors(1) });
            expect(store.all().map((drawing) => drawing.id)).toEqual([first.id, second.id]);
        });

        it.each([
            ['horizontal', 1],
            ['vertical', 1],
            ['trendline', 2],
            ['ray', 2],
            ['text', 1],
            ['fib', 2],
        ] as [DrawingKind, number][])('%s needs %i anchors', (kind, count) => {
            expect(anchorCountFor(kind)).toBe(count);
            expect(() => store.add({ kind, anchors: anchors(count) })).not.toThrow();
        });

        it('rejects a drawing with the wrong anchor count for its kind', () => {
            expect(() => store.add({ kind: 'trendline', anchors: anchors(1) })).toThrow(
                InvalidDrawingError,
            );
            expect(() => store.add({ kind: 'horizontal', anchors: anchors(2) })).toThrow(
                /horizontal/,
            );
        });

        it('rejects a non-finite anchor', () => {
            expect(() =>
                store.add({ kind: 'horizontal', anchors: [{ time: 1_000, price: Number.NaN }] }),
            ).toThrow(/price/);
        });
    });

    describe('updating', () => {
        it('replaces only the named fields', () => {
            const drawing = store.add({ kind: 'trendline', anchors: anchors(2) });
            store.update(drawing.id, { style: { color: '#FF0000', lineWidth: 2 } });

            const updated = store.get(drawing.id)!;
            expect(updated.style.color).toBe('#FF0000');
            expect(updated.anchors).toEqual(drawing.anchors);
        });

        it('moves anchors when given new ones', () => {
            const drawing = store.add({ kind: 'trendline', anchors: anchors(2) });
            const moved = anchors(2).map((anchor) => ({ ...anchor, price: anchor.price + 100 }));
            store.update(drawing.id, { anchors: moved });
            expect(store.get(drawing.id)?.anchors).toEqual(moved);
        });

        it('a locked drawing rejects anchor changes', () => {
            const drawing = store.add({ kind: 'trendline', anchors: anchors(2) });
            store.update(drawing.id, { locked: true });
            expect(() => store.update(drawing.id, { anchors: anchors(2) })).toThrow(/locked/i);
        });

        it('a locked drawing still accepts visibility and unlocking', () => {
            const drawing = store.add({ kind: 'trendline', anchors: anchors(2) });
            store.update(drawing.id, { locked: true });
            expect(() => store.update(drawing.id, { visible: false })).not.toThrow();
            expect(() => store.update(drawing.id, { locked: false })).not.toThrow();
        });

        it('updating an unknown id throws', () => {
            expect(() => store.update('nope', { visible: false })).toThrow(/nope/);
        });

        it('rejects an anchor count that does not match the kind', () => {
            const drawing = store.add({ kind: 'trendline', anchors: anchors(2) });
            expect(() => store.update(drawing.id, { anchors: anchors(3) })).toThrow(
                InvalidDrawingError,
            );
        });
    });

    describe('selection', () => {
        it('starts with nothing selected', () => {
            expect(store.selectedId()).toBeNull();
        });

        it('selects by id', () => {
            const drawing = store.add({ kind: 'horizontal', anchors: anchors(1) });
            store.select(drawing.id);
            expect(store.selectedId()).toBe(drawing.id);
        });

        it('selecting null clears the selection', () => {
            const drawing = store.add({ kind: 'horizontal', anchors: anchors(1) });
            store.select(drawing.id);
            store.select(null);
            expect(store.selectedId()).toBeNull();
        });

        it('selecting an unknown id throws rather than leaving a dangling reference', () => {
            expect(() => store.select('nope')).toThrow(/nope/);
        });

        it('remove clears the selection when the removed drawing was selected', () => {
            const drawing = store.add({ kind: 'horizontal', anchors: anchors(1) });
            store.select(drawing.id);
            store.remove(drawing.id);
            expect(store.selectedId()).toBeNull();
        });

        it('remove leaves a selection pointing at a different drawing alone', () => {
            const kept = store.add({ kind: 'horizontal', anchors: anchors(1) });
            const removed = store.add({ kind: 'horizontal', anchors: anchors(1) });
            store.select(kept.id);
            store.remove(removed.id);
            expect(store.selectedId()).toBe(kept.id);
        });
    });

    describe('removal', () => {
        it('removes by id', () => {
            const drawing = store.add({ kind: 'horizontal', anchors: anchors(1) });
            store.remove(drawing.id);
            expect(store.get(drawing.id)).toBeUndefined();
            expect(store.all()).toHaveLength(0);
        });

        it('removing an unknown id is a no-op', () => {
            expect(() => store.remove('nope')).not.toThrow();
        });

        it('clear removes everything and the selection', () => {
            const drawing = store.add({ kind: 'horizontal', anchors: anchors(1) });
            store.select(drawing.id);
            store.clear();
            expect(store.all()).toHaveLength(0);
            expect(store.selectedId()).toBeNull();
        });
    });

    describe('notification', () => {
        it('notifies on add, update, remove, select and clear', () => {
            const listener = vi.fn();
            store.onChange(listener);

            const drawing = store.add({ kind: 'horizontal', anchors: anchors(1) });
            store.update(drawing.id, { visible: false });
            store.select(drawing.id);
            store.remove(drawing.id);
            store.clear();

            expect(listener).toHaveBeenCalledTimes(5);
        });

        it('stops notifying once unsubscribed', () => {
            const listener = vi.fn();
            store.onChange(listener)();
            store.add({ kind: 'horizontal', anchors: anchors(1) });
            expect(listener).not.toHaveBeenCalled();
        });

        it('does not notify when a removal changed nothing', () => {
            const listener = vi.fn();
            store.onChange(listener);
            store.remove('nope');
            expect(listener).not.toHaveBeenCalled();
        });
    });

    describe('restore', () => {
        it('replaces everything with a loaded set', () => {
            store.add({ kind: 'horizontal', anchors: anchors(1) });
            const loaded = [
                {
                    id: 'd1',
                    kind: 'trendline' as const,
                    anchors: anchors(2),
                    style: {
                        color: '#FFFFFF',
                        lineWidth: 1,
                        lineStyle: 'solid' as const,
                        opacity: 1,
                        fill: true,
                        fontSize: 12,
                    },
                    locked: false,
                    visible: true,
                },
            ];
            store.restore(loaded);
            expect(store.all()).toEqual(loaded);
        });

        it('keeps generating unique ids after a restore', () => {
            store.restore([
                {
                    id: 'd1',
                    kind: 'horizontal' as const,
                    anchors: anchors(1),
                    style: {
                        color: '#FFFFFF',
                        lineWidth: 1,
                        lineStyle: 'solid' as const,
                        opacity: 1,
                        fill: true,
                        fontSize: 12,
                    },
                    locked: false,
                    visible: true,
                },
            ]);
            expect(store.add({ kind: 'horizontal', anchors: anchors(1) }).id).not.toBe('d1');
        });
    });
});
