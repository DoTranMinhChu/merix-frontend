import { beforeEach, describe, expect, it } from 'vitest';
import { DrawingStore } from '../src/drawings/store.js';
import type { DrawingAnchor } from '../src/drawings/types.js';

function at(time: number, price: number): DrawingAnchor {
    return { time, price };
}

/** Store-level drawing management: selection, stacking order, and which chart a drawing belongs to. */
describe('drawing management', () => {
    let store: DrawingStore;

    beforeEach(() => {
        store = new DrawingStore();
    });

    function three(): string[] {
        return [
            store.add({ kind: 'horizontal', anchors: [at(100, 200)] }).id,
            store.add({ kind: 'horizontal', anchors: [at(100, 210)] }).id,
            store.add({ kind: 'horizontal', anchors: [at(100, 220)] }).id,
        ];
    }

    describe('multi-select (DMG-10)', () => {
        it('selects more than one', () => {
            const [a, b] = three();
            store.select(a!);
            store.addToSelection(b!);

            expect([...store.selectedIds()].sort()).toEqual([a, b].sort());
        });

        it('keeps the single selection in step with the set', () => {
            // `selectedId` is what the floating toolbar reads. Two sources of
            // truth would mean a toolbar acting on something the reader did not
            // select.
            const [a, b] = three();
            store.select(a!);
            store.addToSelection(b!);

            expect(store.selectedIds()).toContain(store.selectedId());
        });

        it('drops one from the selection without clearing it', () => {
            const [a, b] = three();
            store.select(a!);
            store.addToSelection(b!);
            store.removeFromSelection(a!);

            expect([...store.selectedIds()]).toEqual([b]);
        });

        it('selects everything inside a marquee', () => {
            const ids = three();
            // Every horizontal spans the chart, so a band of prices catches the
            // ones inside it and no others.
            store.selectWithin((drawing) => drawing.anchors[0]!.price >= 205);

            expect([...store.selectedIds()].sort()).toEqual([ids[1], ids[2]].sort());
        });

        it('a plain select replaces the set rather than adding to it', () => {
            const [a, b] = three();
            store.select(a!);
            store.addToSelection(b!);
            store.select(a!);

            expect([...store.selectedIds()]).toEqual([a]);
        });

        it('forgets a drawing that was removed', () => {
            const [a, b] = three();
            store.select(a!);
            store.addToSelection(b!);
            store.remove(a!);

            expect([...store.selectedIds()]).toEqual([b]);
        });
    });

    describe('stacking order (DMG-12)', () => {
        it('brings one to the front', () => {
            const [a] = three();
            store.bringToFront(a!);
            expect(store.all().at(-1)!.id).toBe(a);
        });

        it('sends one to the back', () => {
            const ids = three();
            store.sendToBack(ids[2]!);
            expect(store.all()[0]!.id).toBe(ids[2]);
        });

        it('leaves the others in their order', () => {
            const ids = three();
            store.bringToFront(ids[0]!);
            expect(store.all().map((drawing) => drawing.id)).toEqual([ids[1], ids[2], ids[0]]);
        });

        it('ignores an id it does not hold', () => {
            const ids = three();
            store.bringToFront('nope');
            expect(store.all().map((drawing) => drawing.id)).toEqual(ids);
        });
    });

    describe('grouping (DMG-11)', () => {
        it('moves a group together', () => {
            const ids = three();
            store.group([ids[0]!, ids[1]!]);

            expect(store.get(ids[0]!)?.groupId).toBeDefined();
            expect(store.get(ids[0]!)?.groupId).toBe(store.get(ids[1]!)?.groupId);
            expect(store.get(ids[2]!)?.groupId).toBeUndefined();
        });

        it('selects the whole group when one of its members is selected', () => {
            const ids = three();
            store.group([ids[0]!, ids[1]!]);
            store.select(ids[0]!);

            expect([...store.selectedIds()].sort()).toEqual([ids[0], ids[1]].sort());
        });

        it('ungroups them again', () => {
            const ids = three();
            store.group([ids[0]!, ids[1]!]);
            store.ungroup(ids[0]!);

            expect(store.get(ids[0]!)?.groupId).toBeUndefined();
            expect(store.get(ids[1]!)?.groupId).toBeUndefined();
        });

        it('refuses a group of one', () => {
            // A group of one is a drawing with extra bookkeeping.
            const ids = three();
            store.group([ids[0]!]);
            expect(store.get(ids[0]!)?.groupId).toBeUndefined();
        });
    });

    describe('where a drawing applies (DMG-20, DMG-21)', () => {
        it('applies everywhere unless told otherwise', () => {
            const [a] = three();
            expect(store.appliesTo(store.get(a!)!, { symbol: 'VN30', timeframe: '1D' })).toBe(true);
        });

        it('hides one pinned to another timeframe', () => {
            // A level drawn on a weekly chart is noise on a one-minute one, and
            // an analyst who says so should not have to delete it.
            const [a] = three();
            store.update(a!, { timeframes: ['1D', '1W'] });

            const drawing = store.get(a!)!;
            expect(store.appliesTo(drawing, { symbol: 'VN30', timeframe: '1D' })).toBe(true);
            expect(store.appliesTo(drawing, { symbol: 'VN30', timeframe: '1m' })).toBe(false);
        });

        it('hides one pinned to another symbol', () => {
            const [a] = three();
            store.update(a!, { symbols: ['FPT'] });

            const drawing = store.get(a!)!;
            expect(store.appliesTo(drawing, { symbol: 'FPT', timeframe: '1D' })).toBe(true);
            expect(store.appliesTo(drawing, { symbol: 'VN30', timeframe: '1D' })).toBe(false);
        });

        it("treats an empty list as 'everywhere', not 'nowhere'", () => {
            // Clearing the restriction is how an analyst undoes it, and reading
            // an empty list as 'nowhere' would make the drawing vanish instead.
            const [a] = three();
            store.update(a!, { timeframes: [] });
            expect(store.appliesTo(store.get(a!)!, { symbol: 'VN30', timeframe: '1m' })).toBe(true);
        });

        it('makes a drawing with the scope it is given (WP-11)', () => {
            const made = store.add({
                kind: 'horizontal',
                anchors: [at(100, 200)],
                symbols: ['VN30'],
                timeframes: ['1D'],
            });
            expect(made.symbols).toEqual(['VN30']);
            expect(made.timeframes).toEqual(['1D']);
            expect(store.appliesTo(made, { symbol: 'HPG', timeframe: '1D' })).toBe(false);
        });
    });

    describe('ids (review M-1)', () => {
        it('never reuses an id, even after a restore of older drawings', () => {
            // An undo of a delete restores d1 after d2 was removed: the next
            // drawing must not become a second d2, or what was bound to d2 (a
            // drawing alert) would follow it.
            const [a, b] = three();
            const kept = store.get(a!)!;
            store.remove(b!);
            store.restore([kept]);
            const next = store.add({ kind: 'horizontal', anchors: [at(100, 230)] });
            expect([a, b]).not.toContain(next.id);
            expect(next.id).toBe('d4');
        });
    });

    describe('copy and paste (DMG-09)', () => {
        it('copies a drawing out as plain data', () => {
            const [a] = three();
            const copied = store.copy([a!]);

            expect(copied).toHaveLength(1);
            expect(copied[0]!.kind).toBe('horizontal');
        });

        it('pastes it back as a new drawing, not the same one', () => {
            const [a] = three();
            const pasted = store.paste(store.copy([a!]));

            expect(pasted[0]!.id).not.toBe(a);
            expect(store.all()).toHaveLength(4);
        });

        it('pastes into a different store, which is the point', () => {
            const [a] = three();
            const other = new DrawingStore();
            other.paste(store.copy([a!]));

            expect(other.all()).toHaveLength(1);
            expect(other.all()[0]!.anchors[0]!.price).toBe(200);
        });

        it('selects what it pasted', () => {
            // Pasting and then hunting for what landed is the whole of the
            // annoyance this removes.
            const [a] = three();
            const pasted = store.paste(store.copy([a!]));

            expect([...store.selectedIds()]).toEqual([pasted[0]!.id]);
        });

        it('pastes nothing from an empty clipboard', () => {
            expect(store.paste([])).toEqual([]);
        });
    });
});
