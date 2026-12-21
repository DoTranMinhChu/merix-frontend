// Chép nguyên từ broker_intelligence `frontend/test/layout-mode.test.ts` ở commit `750b1eb`; đã sửa: đường import, thêm ca điện thoại nằm ngang.
import { describe, expect, it } from 'vitest';
import { LAYOUT_QUERIES, isDrawerMode, layoutModeFor, readLayoutMode } from './layout-mode';

describe('the layout mode', () => {
    describe("from a screen's size and pointer", () => {
        it('calls anything under 600px wide a phone', () => {
            expect(layoutModeFor({ width: 390, height: 664, coarse: true })).toBe('phone');
            expect(layoutModeFor({ width: 599, height: 900, coarse: false })).toBe('phone');
        });

        it('calls a short touch screen a phone on its side', () => {
            expect(layoutModeFor({ width: 750, height: 342, coarse: true })).toBe('phone');
        });

        it('calls a landscape phone (844x390, touch) a phone', () => {
            expect(layoutModeFor({ width: 844, height: 390, coarse: true })).toBe('phone');
        });

        it("leaves a short mouse window at its width's mode", () => {
            // A laptop browser window dragged short is not a phone: it still has a
            // mouse, a keyboard and the width for the docked sidebar.
            expect(layoutModeFor({ width: 1280, height: 420, coarse: false })).toBe('desktop');
            expect(layoutModeFor({ width: 750, height: 420, coarse: false })).toBe('tablet');
        });

        it('calls 600 to 1099 a tablet, both iPad orientations included', () => {
            expect(layoutModeFor({ width: 600, height: 900, coarse: true })).toBe('tablet');
            expect(layoutModeFor({ width: 810, height: 1080, coarse: true })).toBe('tablet');
            expect(layoutModeFor({ width: 1080, height: 810, coarse: true })).toBe('tablet');
            expect(layoutModeFor({ width: 1099, height: 800, coarse: false })).toBe('tablet');
        });

        it('calls 1100 to 2199 a desktop and 2200 up wide', () => {
            expect(layoutModeFor({ width: 1100, height: 700, coarse: false })).toBe('desktop');
            expect(layoutModeFor({ width: 1920, height: 1080, coarse: false })).toBe('desktop');
            expect(layoutModeFor({ width: 2199, height: 1200, coarse: false })).toBe('desktop');
            expect(layoutModeFor({ width: 2200, height: 1200, coarse: false })).toBe('wide');
            expect(layoutModeFor({ width: 3440, height: 1440, coarse: false })).toBe('wide');
        });
    });

    describe("from the browser's media queries", () => {
        /** A matchMedia that answers from a fixed screen, the way a browser would. */
        function screen(width: number, height: number, coarse: boolean) {
            return (query: string): { matches: boolean } => {
                const matches = (part: string): boolean => {
                    const max = /max-width:\s*(\d+)px/u.exec(part);
                    const min = /min-width:\s*(\d+)px/u.exec(part);
                    const maxH = /max-height:\s*(\d+)px/u.exec(part);
                    return (
                        (max === null || width <= Number(max[1])) &&
                        (min === null || width >= Number(min[1])) &&
                        (maxH === null || height <= Number(maxH[1])) &&
                        (!part.includes('pointer: coarse') || coarse)
                    );
                };
                return { matches: query.split(',').some((part) => matches(part)) };
            };
        }

        it('agrees with the size rule on every screen the specs run on', () => {
            const screens: [number, number, boolean][] = [
                [390, 664, true],
                [750, 342, true],
                [810, 1080, true],
                [1080, 810, true],
                [1280, 720, false],
                [1920, 1080, false],
                [2560, 1440, false],
            ];
            for (const [width, height, coarse] of screens) {
                expect(readLayoutMode(screen(width, height, coarse))).toBe(
                    layoutModeFor({ width, height, coarse }),
                );
            }
        });

        it('is a desktop where there is no matchMedia at all', () => {
            expect(readLayoutMode(undefined)).toBe('desktop');
        });

        it('keeps its thresholds in one place', () => {
            expect(Object.keys(LAYOUT_QUERIES).sort()).toEqual(['phone', 'tablet', 'wide']);
        });
    });

    it('opens the sidebar as a drawer on phones and tablets only', () => {
        expect(isDrawerMode('phone')).toBe(true);
        expect(isDrawerMode('tablet')).toBe(true);
        expect(isDrawerMode('desktop')).toBe(false);
        expect(isDrawerMode('wide')).toBe(false);
    });
});
