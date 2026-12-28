// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart, IDrawings } from '../src/core/chart.js';
import { CommandStack } from '../src/drawings/commands.js';
import type { Drawing } from '../src/drawings/types.js';
import { createFakeRaf, createRecordingContext } from './helpers/recording-context.js';
import { FIRST_BAR_TIME, ONE_DAY_MS, makeBars } from './helpers/fixtures.js';

const STYLE = {
    color: '#60A5FA',
    lineWidth: 1.5,
    lineStyle: 'solid' as const,
    opacity: 1,
    fill: true,
    fontSize: 12,
};

function shape(id: string, kind: Drawing['kind'] = 'trendline'): Drawing {
    const count = kind === 'horizontal' ? 1 : 2;
    return {
        id,
        kind,
        anchors: Array.from({ length: count }, (_, n) => ({
            time: FIRST_BAR_TIME + (10 + n * 20) * ONE_DAY_MS,
            price: 100 + n * 5,
        })),
        style: STYLE,
        locked: false,
        visible: true,
    };
}

const ids = (drawings: IDrawings): string[] => drawings.all().map((drawing) => drawing.id);

describe('every drawing edit is undoable', () => {
    let chart: IChart;
    let drawings: IDrawings;

    beforeEach(() => {
        const container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 1000,
            height: 600,
        });
        chart.addCandlestickSeries().setData(makeBars(200));
        raf.tick();
        drawings = chart.drawings();
        drawings.replaceAll([shape('a'), shape('b'), shape('f', 'fib')]);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    /** Làm thao tác, rồi kiểm undo đưa về trước và redo đưa lại sau. */
    function roundTrip(act: () => void, read: () => unknown): void {
        const before = read();
        act();
        const after = read();
        expect(after).not.toEqual(before);
        expect(drawings.canUndo()).toBe(true);
        drawings.undo();
        expect(read()).toEqual(before);
        drawings.redo();
        expect(read()).toEqual(after);
    }

    it('update colour', () => {
        roundTrip(
            () => drawings.update('a', { style: { color: '#FF0000' } }),
            () => drawings.get('a')!.style.color,
        );
    });

    it('updateMany is one step for every id, and quick repeats merge', () => {
        const colours = () => drawings.all().map((d) => d.style.color);
        drawings.updateMany(['a', 'b', 'f'], { style: { color: '#FF0000' } });
        drawings.updateMany(['f', 'b', 'a'], { style: { color: '#00FF00' } });
        expect(colours()).toEqual(['#00FF00', '#00FF00', '#00FF00']);
        drawings.undo();
        expect(colours()).toEqual(['#60A5FA', '#60A5FA', '#60A5FA']);
        expect(drawings.canUndo()).toBe(false);
        drawings.redo();
        expect(colours()).toEqual(['#00FF00', '#00FF00', '#00FF00']);
    });

    it('updateMany refuses like update and changes nothing', () => {
        drawings.update('b', { locked: true });
        const before = structuredClone(drawings.all());
        expect(() => drawings.updateMany(['a', 'b'], { text: 'x' })).toThrow();
        expect(drawings.all()).toEqual(before);
        drawings.undo();
        expect(drawings.get('b')!.locked).toBe(false);
    });

    it('setLevels', () => {
        roundTrip(
            () => drawings.setLevels('f', [{ ratio: 0.5, color: '#FF0000', visible: true }]),
            () => drawings.get('f')!.levels,
        );
    });

    it('remove', () => {
        roundTrip(
            () => drawings.remove('a'),
            () => ids(drawings),
        );
    });

    it('bringToFront', () => {
        roundTrip(
            () => drawings.bringToFront('a'),
            () => ids(drawings),
        );
    });

    it('sendToBack', () => {
        roundTrip(
            () => drawings.sendToBack('f'),
            () => ids(drawings),
        );
    });

    it('group then ungroup', () => {
        const groups = (): (string | undefined)[] =>
            drawings.all().map((drawing) => drawing.groupId);
        roundTrip(() => drawings.group(['a', 'b']), groups);
        roundTrip(() => drawings.ungroup('a'), groups);
    });

    it('paste two drawings', () => {
        roundTrip(
            () => drawings.paste([shape('a'), shape('b')]),
            () => drawings.all().length,
        );
        // Làm lại giữ đúng id đã dán, không sinh id mới.
        const pasted = ids(drawings).slice(3);
        drawings.undo();
        drawings.redo();
        expect(ids(drawings).slice(3)).toEqual(pasted);
    });

    it('undo and redo of a remove or a paste bring back the selection of that moment', () => {
        const picked = () => ({ id: drawings.selectedId(), ids: [...drawings.selectedIds()] });
        drawings.select('a');
        drawings.remove('a');
        expect(picked()).toEqual({ id: null, ids: [] });
        drawings.undo();
        expect(picked()).toEqual({ id: 'a', ids: ['a'] });
        drawings.redo();
        expect(picked()).toEqual({ id: null, ids: [] });

        drawings.paste([shape('a'), shape('b')]);
        const pasted = picked();
        expect(pasted.ids).toHaveLength(2);
        drawings.undo();
        expect(picked()).toEqual({ id: null, ids: [] });
        drawings.redo();
        expect(picked()).toEqual(pasted);
    });

    describe('coalescing', () => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(1_000_000);
        });

        const colour = (): string => drawings.get('a')!.style.color;
        const later = (ms: number): void => void vi.setSystemTime(Date.now() + ms);

        it('coalesces quick edits of one field', () => {
            const original = colour();
            drawings.update('a', { style: { color: '#000001' } });
            later(300);
            drawings.update('a', { style: { color: '#000002' } });
            later(300);
            drawings.update('a', { style: { color: '#000003' } });
            later(1_500);
            drawings.update('a', { style: { color: '#000004' } });

            drawings.undo();
            expect(colour()).toBe('#000003');
            drawings.undo();
            expect(colour()).toBe(original);
            expect(drawings.canUndo()).toBe(false);
        });

        it('a different field in between is its own step', () => {
            const original = colour();
            drawings.update('a', { style: { color: '#000001' } });
            later(100);
            drawings.update('a', { text: 'x' });
            later(100);
            drawings.update('a', { style: { color: '#000002' } });

            drawings.undo();
            expect(colour()).toBe('#000001');
            drawings.undo();
            expect(drawings.get('a')!.text).toBeUndefined();
            drawings.undo();
            expect(colour()).toBe(original);
        });

        it('undo then redo restores the last value', () => {
            drawings.update('a', { style: { color: '#000001' } });
            later(300);
            drawings.update('a', { style: { color: '#000002' } });
            drawings.undo();
            drawings.redo();
            expect(colour()).toBe('#000002');
        });

        it('does not merge into an edit that was undone', () => {
            let now = 0;
            const stack = new CommandStack(10, () => now);
            let value = 0;
            const set = (next: number): void => {
                const before = value;
                stack.execute(
                    { label: 'set', do: () => (value = next), undo: () => (value = before) },
                    'k',
                );
            };
            set(1);
            now = 1_500;
            set(2);
            stack.undo();
            // Trong cửa sổ gộp của lần sửa vừa bị hoàn tác, nhưng không được gộp vào `set(1)`.
            now = 1_600;
            set(3);
            stack.undo();
            expect(value).toBe(1);
        });

        it('a long coalesced run undoes in one call, not one nested closure per merge', () => {
            const stack = new CommandStack(10, () => 0);
            let value = 0;
            const undo = (): void => void (value = 0);
            for (let next = 1; next <= 100_000; next += 1)
                stack.execute({ label: 'set', do: () => (value = next), undo }, 'k');
            // Bọc `undo` của lệnh trên cùng mỗi lần gộp thì hoàn tác lồng 100.000 lời gọi và tràn
            // ngăn xếp.
            expect(() => stack.undo()).not.toThrow();
            expect(value).toBe(0);
        });

        it('coalesces quick level edits of one fib', () => {
            const levels = (ratio: number) => [{ ratio, visible: true }];
            drawings.setLevels('f', levels(0.1));
            later(300);
            drawings.setLevels('f', levels(0.2));
            later(1_500);
            drawings.setLevels('f', levels(0.3));

            drawings.undo();
            expect(drawings.get('f')!.levels).toEqual(levels(0.2));
            drawings.undo();
            expect(drawings.get('f')!.levels).toBeUndefined();
            expect(drawings.canUndo()).toBe(false);
        });
    });

    it('an update that changes nothing adds no step', () => {
        drawings.update('a', { style: { color: drawings.get('a')!.style.color } });
        expect(drawings.canUndo()).toBe(false);
    });
});
