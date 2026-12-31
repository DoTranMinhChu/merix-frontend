import { beforeEach, describe, expect, it } from 'vitest';
import { DrawingStore } from '../src/drawings/store.js';
import { drawDrawings } from '../src/drawings/render.js';
import { levelsFor } from '../src/drawings/levels.js';
import { FIB_LEVELS, type FibLevel } from '../src/drawings/types.js';
import { readDrawings } from '../src/serialization/schema.js';
import type { DrawingProjection } from '../src/drawings/projection.js';
import type { Rect } from '../src/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';

const RECT: Rect = { x: 0, y: 0, width: 800, height: 400 };

/** Thời gian là x, giá là y, để đọc phép thử như toạ độ. */
const projection: DrawingProjection = {
    timeToX: (time) => RECT.x + time,
    priceToY: (price) => RECT.y + price,
    xToTime: (x) => x - RECT.x,
    yToPrice: (y) => y - RECT.y,
    timeToIndex: (time: number) => time / 1_000,
};

const FIB_ANCHORS = [
    { time: 100, price: 100 },
    { time: 400, price: 200 },
];

describe('fib levels', () => {
    let store: DrawingStore;
    let recording: RecordingContext;
    let id: string;

    function draw(): void {
        recording.reset();
        drawDrawings(recording.ctx, {
            drawings: store.all(),
            selectedId: null,
            projection,
            rect: RECT,
            locale: 'en',
        });
    }

    function levelLines(): number {
        return recording.calls.filter((call) => call.method === 'moveTo').length;
    }

    function labels(): readonly string[] {
        return recording.calls
            .filter((call) => call.method === 'fillText')
            .map((call) => String(call.args[0]));
    }

    beforeEach(() => {
        store = new DrawingStore();
        recording = createRecordingContext();
        store.add({ kind: 'fib', anchors: FIB_ANCHORS });
        id = store.all().at(-1)!.id;
    });

    describe('the default set', () => {
        it('is what a fib draws when nothing has been changed', () => {
            expect(levelsFor(store.get(id)!).map((level) => level.ratio)).toEqual([...FIB_LEVELS]);
        });

        it('is inherited rather than copied in', () => {
            // Hình chưa sửa thì không mang mức riêng, để đổi mặc định thì nó đổi theo.
            expect(store.get(id)!.levels).toBeUndefined();
        });
    });

    describe('editing', () => {
        it('takes a level set the analyst chose', () => {
            store.setLevels(id, [
                { ratio: 0, visible: true },
                { ratio: 0.705, visible: true },
                { ratio: 1, visible: true },
            ]);

            expect(levelsFor(store.get(id)!).map((level) => level.ratio)).toEqual([0, 0.705, 1]);
        });

        it('keeps them in order however they were handed over', () => {
            // Phải sắp theo tỉ lệ, không theo thứ tự nhập.
            store.setLevels(id, [
                { ratio: 1, visible: true },
                { ratio: 0, visible: true },
                { ratio: 0.5, visible: true },
            ]);

            expect(levelsFor(store.get(id)!).map((level) => level.ratio)).toEqual([0, 0.5, 1]);
        });

        it('drops a duplicate ratio rather than drawing one line twice', () => {
            store.setLevels(id, [
                { ratio: 0.5, visible: true },
                { ratio: 0.5, visible: true, color: '#FF0000' },
            ]);

            expect(levelsFor(store.get(id)!)).toHaveLength(1);
        });

        it('refuses a ratio that is not a finite number', () => {
            store.setLevels(id, [
                { ratio: 0, visible: true },
                { ratio: Number.NaN, visible: true },
                { ratio: 1, visible: true },
            ]);

            expect(levelsFor(store.get(id)!).map((level) => level.ratio)).toEqual([0, 1]);
        });

        it('goes back to inheriting when the set is cleared', () => {
            store.setLevels(id, [{ ratio: 0.5, visible: true }]);
            store.setLevels(id, null);

            expect(store.get(id)!.levels).toBeUndefined();
            expect(levelsFor(store.get(id)!)).toHaveLength(FIB_LEVELS.length);
        });

        it('leaves a drawing that has no levels alone', () => {
            store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 200, price: 150 },
                ],
            });
            const line = store.all().at(-1)!.id;

            store.setLevels(line, [{ ratio: 0.5, visible: true }]);

            // Loại hình không có mức thì không được lưu mức.
            expect(store.get(line)!.levels).toBeUndefined();
        });
    });

    describe('drawing', () => {
        it('draws one line per visible level', () => {
            store.setLevels(id, [
                { ratio: 0, visible: true },
                { ratio: 0.5, visible: true },
                { ratio: 1, visible: true },
            ]);
            draw();

            expect(levelLines()).toBe(3);
        });

        it('draws nothing for a level that was switched off', () => {
            store.setLevels(id, [
                { ratio: 0, visible: true },
                { ratio: 0.5, visible: false },
                { ratio: 1, visible: true },
            ]);
            draw();

            // Ẩn chứ không xoá mức.
            expect(levelLines()).toBe(2);
        });

        it("uses a level's own colour where it has one", () => {
            store.setLevels(id, [
                { ratio: 0, visible: true },
                { ratio: 0.618, visible: true, color: '#FF00FF' },
            ]);
            draw();

            expect(recording.assignmentsTo('strokeStyle')).toContain('#FF00FF');
        });

        it('writes the label the analyst gave it', () => {
            store.setLevels(id, [{ ratio: 0.618, visible: true, label: 'The one that matters' }]);
            draw();

            expect(labels().some((text) => text.includes('The one that matters'))).toBe(true);
        });

        it('falls back to the ratio and the price when there is no label', () => {
            store.setLevels(id, [{ ratio: 0.618, visible: true }]);
            draw();

            // Nhãn tự sinh gồm phần trăm và giá.
            expect(labels().some((text) => text.includes('61.8%'))).toBe(true);
        });
    });

    describe('persistence', () => {
        const levels: readonly FibLevel[] = [
            { ratio: 0, visible: true },
            { ratio: 0.705, visible: false, color: '#FF00FF', label: 'Mine' },
        ];

        it('round-trips an edited set', () => {
            store.setLevels(id, levels);
            expect(readDrawings(store.all()).drawings[0]!.levels).toEqual(levels);
        });

        it('reads a fib saved before levels were editable', () => {
            const restored = readDrawings(store.all()).drawings[0]!;
            expect(restored.levels).toBeUndefined();
            expect(levelsFor(restored)).toHaveLength(FIB_LEVELS.length);
        });

        it('drops a level the payload wrote badly and keeps the rest', () => {
            // Dữ liệu từ kho trình duyệt nên không tin được.
            const { drawings } = readDrawings([
                {
                    ...store.get(id)!,
                    levels: [
                        { ratio: 0.5, visible: true },
                        { ratio: 'nonsense' },
                        { visible: true },
                    ],
                },
            ]);

            expect(drawings[0]!.levels).toEqual([{ ratio: 0.5, visible: true }]);
        });
    });
});
