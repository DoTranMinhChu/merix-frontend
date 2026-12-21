// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ASSET_CHART_STATE, RANGES, type AssetChartState } from '../../terminal/assetChart';
import { wireChartToolbar } from './chartToolbar';

/** Thanh công cụ dựng giống `CandleChart.astro`. */
const html = `
<div class="ctb">
    <span class="chips" role="group" data-chart="timeframe">
        <button class="chip" type="button" data-value="1D">D</button>
        <button class="chip" type="button" data-value="1W">W</button>
        <button class="chip" type="button" data-value="1M">M</button>
    </span>
    <span class="chips" role="group" data-chart="range">
        ${RANGES.map((r) => `<button class="chip" type="button" data-value="${r}">${r}</button>`).join('')}
    </span>
    <details class="ctb-menu">
        <summary class="chip">Indicators</summary>
        <fieldset class="ctb-pop">
            <label><input type="checkbox" data-quick="ma20" /> MA20</label>
            <label><input type="checkbox" data-quick="rsi14" /> RSI14</label>
        </fieldset>
    </details>
</div>
<p id="outside">outside</p>`;

let root: HTMLElement;
let setState: ReturnType<typeof vi.fn<(s: Partial<AssetChartState>) => Promise<void>>>;
let unwire: () => void;

beforeEach(() => {
    document.body.innerHTML = html;
    root = document.body;
    setState = vi.fn(async () => {});
    unwire = wireChartToolbar(
        root,
        { setState },
        { ...DEFAULT_ASSET_CHART_STATE, quick: ['ma20'] },
    );
});
afterEach(() => unwire());

const button = (group: string, value: string) =>
    root.querySelector<HTMLButtonElement>(`[data-chart="${group}"] [data-value="${value}"]`)!;

describe('wireChartToolbar', () => {
    it('reflects the saved state', () => {
        expect(button('timeframe', '1D').getAttribute('aria-pressed')).toBe('true');
        expect(button('range', '6M').getAttribute('aria-pressed')).toBe('true');
        expect(root.querySelector<HTMLInputElement>('[data-quick="ma20"]')!.checked).toBe(true);
        expect(root.querySelector<HTMLInputElement>('[data-quick="rsi14"]')!.checked).toBe(false);
    });

    it('click selects one value and sets the chart state', () => {
        button('timeframe', '1W').click();
        expect(button('timeframe', '1W').getAttribute('aria-pressed')).toBe('true');
        expect(button('timeframe', '1D').getAttribute('aria-pressed')).toBe('false');
        expect(setState).toHaveBeenCalledWith({ timeframe: '1W' });
    });

    it('ArrowRight moves to the next button', () => {
        button('timeframe', '1D').dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
        );
        expect(document.activeElement).toBe(button('timeframe', '1W'));
        expect(setState).toHaveBeenCalledWith({ timeframe: '1W' });
    });

    it('quick checkboxes send the checked list', () => {
        const rsi = root.querySelector<HTMLInputElement>('[data-quick="rsi14"]')!;
        rsi.checked = true;
        rsi.dispatchEvent(new Event('change'));
        expect(setState).toHaveBeenCalledWith({ quick: ['ma20', 'rsi14'] });
    });

    it('Escape closes the menu and focuses its summary', () => {
        const menu = root.querySelector('details')!;
        menu.open = true;
        root.querySelector<HTMLInputElement>('[data-quick="ma20"]')!.focus();
        menu.querySelector('input')!.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
        expect(menu.open).toBe(false);
        expect(document.activeElement).toBe(menu.querySelector('summary'));
    });

    it('pointerdown outside closes the menu, inside keeps it', () => {
        const menu = root.querySelector('details')!;
        menu.open = true;
        menu.querySelector('input')!.dispatchEvent(
            new PointerEvent('pointerdown', { bubbles: true }),
        );
        expect(menu.open).toBe(true);
        document
            .querySelector('#outside')!
            .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        expect(menu.open).toBe(false);
    });

    it('ALL keeps the range group busy until the chart has loaded everything', async () => {
        let release!: () => void;
        setState.mockImplementation(() => new Promise<void>((resolve) => (release = resolve)));
        button('range', 'ALL').click();
        const group = root.querySelector('[data-chart="range"]')!;
        expect(group.getAttribute('aria-busy')).toBe('true');
        expect(button('range', '1Y').disabled).toBe(true);

        release();
        await vi.waitFor(() => expect(group.hasAttribute('aria-busy')).toBe(false));
        expect(button('range', '1Y').disabled).toBe(false);
    });
});
