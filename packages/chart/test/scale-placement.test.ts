import { beforeEach, describe, expect, it } from 'vitest';
import { PaneLayout, PRICE_AXIS_WIDTH } from '../src/layout/pane-layout.js';

const WIDTH = 800;
const HEIGHT = 600;

/** Where the price axis sits: right (default), left, or both. */
describe('price axis placement', () => {
    let layout: PaneLayout;

    beforeEach(() => {
        layout = new PaneLayout();
        layout.setPanes([{ id: 'main', heightRatio: 1 }]);
        layout.setSize(WIDTH, HEIGHT, 1);
    });

    it('puts the axis on the right by default', () => {
        expect(layout.priceAxisRect('main').x).toBe(WIDTH - PRICE_AXIS_WIDTH);
        expect(layout.paneRect('main').x).toBe(0);
    });

    it('puts the axis on the left when asked', () => {
        layout.setPriceAxisPlacement('left');

        expect(layout.priceAxisRect('main').x).toBe(0);
        // The plot moves over to make room; a plot that stayed at zero would be
        // drawn underneath the axis.
        expect(layout.paneRect('main').x).toBe(PRICE_AXIS_WIDTH);
    });

    it('puts one on each side when asked for both', () => {
        layout.setPriceAxisPlacement('both');

        expect(layout.priceAxisRect('main').x).toBe(WIDTH - PRICE_AXIS_WIDTH);
        expect(layout.leftPriceAxisRect('main')?.x).toBe(0);
        expect(layout.paneRect('main').x).toBe(PRICE_AXIS_WIDTH);
    });

    it('has no left axis unless one was asked for', () => {
        expect(layout.leftPriceAxisRect('main')).toBeNull();
        layout.setPriceAxisPlacement('left');
        expect(layout.leftPriceAxisRect('main')).not.toBeNull();
    });

    it('narrows the plot by one gutter, or two', () => {
        expect(layout.paneRect('main').width).toBe(WIDTH - PRICE_AXIS_WIDTH);

        layout.setPriceAxisPlacement('both');
        expect(layout.paneRect('main').width).toBe(WIDTH - 2 * PRICE_AXIS_WIDTH);
    });

    it('keeps the time axis under the plot, wherever the price axis is', () => {
        layout.setPriceAxisPlacement('left');
        const time = layout.timeAxisRect();
        const pane = layout.paneRect('main');

        expect(time.x).toBe(pane.x);
        expect(time.width).toBe(pane.width);
    });

    it('does not let two gutters swallow a narrow chart', () => {
        // A phone-width chart with both axes would otherwise have a plot of
        // negative width, and every coordinate derived from it would be nonsense.
        layout.setSize(80, HEIGHT, 1);
        layout.setPriceAxisPlacement('both');

        expect(layout.paneRect('main').width).toBeGreaterThanOrEqual(0);
    });

    it('says where the axis is', () => {
        expect(layout.priceAxisPlacement()).toBe('right');
        layout.setPriceAxisPlacement('both');
        expect(layout.priceAxisPlacement()).toBe('both');
    });
});
