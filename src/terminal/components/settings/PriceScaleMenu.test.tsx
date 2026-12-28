// @vitest-environment happy-dom
// Dựa trên broker_intelligence `frontend/test/price-scale-menu.test.tsx` (9 ca) và
// `price-scale-menu-contract.test.tsx` (4 ca) (`750b1eb`); đã sửa: Solid, dựng riêng menu thay cho
// cả `App`, lựa chọn đi qua `onScale`/`onSettings` (kho lo việc lưu), bỏ khoá thang và đếm ngược.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, Show } from 'solid-js';
import type { IChart } from '@merix/chart';
import { terminalT, type TerminalKey } from '../../i18n';
import type { ChartSettings, SlotScale } from '../../workspace/storage';
import { PriceScaleMenu } from './PriceScaleMenu';

const t = terminalT('vi');
afterEach(cleanup);

function open(initial: Partial<SlotScale> = {}, locked = false) {
    const state = { auto: true, lastPrice: true };
    const chart = {
        priceScale: () => ({ isAutoScaled: () => state.auto }),
        setAutoScale: vi.fn((_pane: string, on: boolean) => (state.auto = on)),
        lastPriceLineVisible: () => state.lastPrice,
        previousCloseLineVisible: () => true,
        rangeLabelsVisible: () => false,
        indicatorValueLabels: () => false,
    };
    const [scale, setScale] = createSignal<SlotScale>({
        mode: 'linear',
        inverted: false,
        side: 'right',
        ...initial,
    });
    const onScale = vi.fn((patch: Partial<SlotScale>) => setScale((s) => ({ ...s, ...patch })));
    const onSettings = vi.fn((patch: ChartSettings) => {
        state.lastPrice = patch.lastPriceLine ?? state.lastPrice;
    });
    const [shown, setShown] = createSignal(true);
    const onClose = vi.fn(() => setShown(false));
    render(() => (
        <Show when={shown()}>
            <PriceScaleMenu
                at={{ x: 100, y: 100 }}
                scale={scale()}
                locked={locked}
                chart={chart as unknown as IChart}
                locale="vi"
                onScale={onScale}
                onSettings={onSettings}
                onClose={onClose}
            />
        </Show>
    ));
    const reopen = () => setShown(true);
    return { chart, onScale, onSettings, onClose, reopen };
}

const roles = () =>
    [...screen.getByRole('menu').querySelectorAll<HTMLButtonElement>('button')].map((el) =>
        el.querySelector('span:last-child')?.textContent?.trim(),
    );
const named = (key: TerminalKey) =>
    [...screen.getByRole('menu').querySelectorAll<HTMLButtonElement>('button')].find(
        (el) => el.querySelector('span:last-child')?.textContent?.trim() === t(key),
    )!;
const openLabels = () => fireEvent.click(named('scaleMenu.labels'));

describe('PriceScaleMenu', () => {
    it('opens as a labelled menu at the pointer, focus on the first item', () => {
        open();
        const menu = screen.getByRole('menu', { name: t('scaleMenu.label') });
        expect(menu.style.left).toBe('100px');
        expect(document.activeElement).toBe(named('scaleMenu.regular'));
    });

    it('valid menu structure: one name, no stray text, no popup claim for the labels group', () => {
        open({ mode: 'percentage' }, true);
        const menu = screen.getByRole('menu');
        expect(menu.querySelector(`[role="group"][aria-label="${t('scaleMenu.label')}"]`)).toBe(
            null,
        );
        const note = menu.querySelector('.menu-note')!;
        expect(note.getAttribute('role')).toBe('none');
        expect(named('scaleMenu.regular').getAttribute('aria-describedby')).toBe(note.id);
        expect(named('scaleMenu.percent').hasAttribute('aria-describedby')).toBe(false);
        expect(named('scaleMenu.labels').hasAttribute('aria-haspopup')).toBe(false);
        expect(named('scaleMenu.labels').getAttribute('aria-expanded')).toBe('false');
    });

    it('lists modes, invert, auto, side, labels and reset', () => {
        open();
        expect(roles()).toEqual(
            (
                [
                    'scaleMenu.regular',
                    'scaleMenu.percent',
                    'scaleMenu.indexed',
                    'scaleMenu.logarithmic',
                    'scaleMenu.invert',
                    'scaleMenu.autoScale',
                    'scaleMenu.moveLeft',
                    'scaleMenu.labels',
                    'scaleMenu.reset',
                ] as const
            ).map((key) => t(key)),
        );
        openLabels();
        expect(roles()).toEqual(
            expect.arrayContaining(
                (
                    [
                        'scaleMenu.lastPrice',
                        'scaleMenu.previousClose',
                        'scaleMenu.highLow',
                        'scaleMenu.indicatorValues',
                    ] as const
                ).map((key) => t(key)),
            ),
        );
    });

    it('shows the current state of each toggle', () => {
        open();
        openLabels();
        const checked = (key: TerminalKey) => named(key).getAttribute('aria-checked');
        expect(checked('scaleMenu.autoScale')).toBe('true');
        expect(checked('scaleMenu.lastPrice')).toBe('true');
        expect(checked('scaleMenu.regular')).toBe('true');
        expect(checked('scaleMenu.logarithmic')).toBe('false');
        expect(checked('scaleMenu.highLow')).toBe('false');
    });

    it('switches to a percentage axis and remembers it', () => {
        const { onScale, reopen } = open();
        fireEvent.click(named('scaleMenu.percent'));
        expect(onScale).toHaveBeenCalledWith({ mode: 'percentage' });
        reopen();
        expect(named('scaleMenu.percent').getAttribute('aria-checked')).toBe('true');
        expect(named('scaleMenu.regular').getAttribute('aria-checked')).toBe('false');
    });

    it('turns the logarithmic scale on and closes', () => {
        const { onScale, onClose } = open();
        fireEvent.click(named('scaleMenu.logarithmic'));
        expect(onScale).toHaveBeenCalledWith({ mode: 'logarithmic' });
        expect(onClose).toHaveBeenCalled();
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it('turns the last price line off', () => {
        const { onSettings, reopen } = open();
        openLabels();
        fireEvent.click(named('scaleMenu.lastPrice'));
        expect(onSettings).toHaveBeenCalledWith({ lastPriceLine: false });
        reopen();
        openLabels();
        expect(named('scaleMenu.lastPrice').getAttribute('aria-checked')).toBe('false');
    });

    it('reports every other label toggle', () => {
        for (const [key, patch] of [
            ['scaleMenu.previousClose', { previousCloseLine: false }],
            ['scaleMenu.highLow', { highLowLabels: true }],
            ['scaleMenu.indicatorValues', { indicatorValues: true }],
        ] as const) {
            const { onSettings } = open();
            openLabels();
            fireEvent.click(named(key));
            expect(onSettings).toHaveBeenCalledWith(patch);
            cleanup();
        }
    });

    it('reports invert and the side of the scale', () => {
        const first = open();
        fireEvent.click(named('scaleMenu.invert'));
        expect(first.onScale).toHaveBeenCalledWith({ inverted: true });
        cleanup();
        const second = open({ side: 'left' });
        fireEvent.click(named('scaleMenu.moveRight'));
        expect(second.onScale).toHaveBeenCalledWith({ side: 'right' });
    });

    it('closes on Escape and on a press outside without changing anything', () => {
        const first = open();
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(first.onClose).toHaveBeenCalled();
        expect(first.onScale).not.toHaveBeenCalled();
        cleanup();
        const second = open();
        fireEvent.pointerDown(document.body);
        expect(second.onClose).toHaveBeenCalled();
        expect(second.onScale).not.toHaveBeenCalled();
    });

    it('closes the other menus when it opens, and closes for them, a resize or Tab', () => {
        const others = vi.fn();
        document.addEventListener('merix:menu-open', others);
        const first = open();
        document.removeEventListener('merix:menu-open', others);
        expect(others).toHaveBeenCalledTimes(1);
        document.dispatchEvent(new CustomEvent('merix:menu-open'));
        expect(first.onClose).toHaveBeenLastCalledWith(false);
        first.reopen();
        fireEvent.resize(window);
        expect(first.onClose).toHaveBeenLastCalledWith(false);
        first.reopen();
        fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' });
        expect(first.onClose).toHaveBeenLastCalledWith(true);
    });

    it('moves between items with the arrow keys', () => {
        open();
        const menu = screen.getByRole('menu');
        fireEvent.keyDown(menu, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(named('scaleMenu.percent'));
        fireEvent.keyDown(menu, { key: 'End' });
        expect(document.activeElement).toBe(named('scaleMenu.reset'));
    });

    it('turns auto scale off through the chart, without storing it', () => {
        const { chart, onScale, onSettings } = open();
        fireEvent.click(named('scaleMenu.autoScale'));
        expect(chart.setAutoScale).toHaveBeenCalledWith('main', false);
        expect(onScale).not.toHaveBeenCalled();
        expect(onSettings).not.toHaveBeenCalled();
    });

    it('reset scale turns auto scale back on', () => {
        const { chart } = open();
        fireEvent.click(named('scaleMenu.reset'));
        expect(chart.setAutoScale).toHaveBeenCalledWith('main', true);
    });

    it('locks the mode to percent while the slot has comparisons', () => {
        open({ mode: 'percentage' }, true);
        for (const key of [
            'scaleMenu.regular',
            'scaleMenu.indexed',
            'scaleMenu.logarithmic',
        ] as const)
            expect(named(key).disabled).toBe(true);
        expect(named('scaleMenu.percent').disabled).toBe(false);
        expect(named('scaleMenu.percent').getAttribute('aria-checked')).toBe('true');
        expect(screen.getByRole('menu').textContent).toContain(t('scale.lockedByCompare'));
    });
});
