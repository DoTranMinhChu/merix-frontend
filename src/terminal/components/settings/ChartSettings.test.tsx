// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { terminalT, type TerminalKey } from '../../i18n';
import { createWorkspaceStore } from '../../state/workspace';
import { DEFAULT_WORKSPACE, type ChartSettings as Settings } from '../../workspace/storage';
import { ChartSettings, ChartSettingsHost, type ChartSettingsDefaults } from './ChartSettings';

const t = terminalT('vi');
afterEach(cleanup);

const DEFAULTS: ChartSettingsDefaults = {
    upColor: '#089981',
    downColor: '#F23645',
    wickUpColor: '#089981',
    wickDownColor: '#F23645',
    borderVisible: false,
    lastPriceLine: true,
    previousCloseLine: false,
    highLowLabels: false,
    indicatorValues: true,
    rightMargin: 5,
    gridHorizontal: true,
    gridVertical: true,
    gridColor: '#222222',
    crosshairColor: '#333333',
    watermark: false,
    events: true,
};

function open(settings: Settings = {}) {
    const onChange = vi.fn();
    const onReset = vi.fn();
    const onClose = vi.fn();
    render(() => (
        <ChartSettings
            locale="vi"
            settings={settings}
            defaults={DEFAULTS}
            onChange={onChange}
            onReset={onReset}
            onClose={onClose}
        />
    ));
    const dialog = screen.getByRole('dialog', { name: t('settings.chartTitle') });
    const tab = (key: TerminalKey) =>
        fireEvent.click(within(dialog).getByRole('tab', { name: t(key) }));
    return { dialog, tab, onChange, onReset, onClose };
}

const hexOf = (group: TerminalKey) => {
    const swatches = screen.getByRole('group', { name: t(group) });
    return swatches.parentElement!.querySelector<HTMLInputElement>('input.props-hex')!;
};
const enter = (field: HTMLElement, text: string) => {
    (field as HTMLInputElement).value = text;
    fireEvent.change(field);
};

describe('ChartSettingsHost', () => {
    it('reset offers an undo that restores the settings, and does nothing when unchanged', () => {
        const { ws, actions } = createWorkspaceStore({
            initial: { ...DEFAULT_WORKSPACE, chartSettings: { precision: 3 } },
            storage: null,
            locale: 'vi',
        });
        const push = vi.fn();
        render(() => (
            <ChartSettingsHost
                locale="vi"
                ws={ws}
                actions={actions}
                notices={{ push }}
                defaults={DEFAULTS}
                onClose={() => {}}
            />
        ));
        const reset = () =>
            fireEvent.click(screen.getByRole('button', { name: t('settings.resetChart') }));
        reset();
        expect(ws.chartSettings).toEqual({});
        expect(push).toHaveBeenCalledTimes(1);
        push.mock.calls[0]![2].run();
        expect(ws.chartSettings).toEqual({ precision: 3 });
        actions.resetChartSettings();
        reset();
        expect(push).toHaveBeenCalledTimes(1);
    });

    it('a refused right margin is cleared when reset or undo puts a valid value back', () => {
        const { ws, actions } = createWorkspaceStore({
            initial: { ...DEFAULT_WORKSPACE, chartSettings: { rightMargin: 10 } },
            storage: null,
            locale: 'vi',
        });
        const push = vi.fn();
        render(() => (
            <ChartSettingsHost
                locale="vi"
                ws={ws}
                actions={actions}
                notices={{ push }}
                defaults={DEFAULTS}
                onClose={() => {}}
            />
        ));
        fireEvent.click(screen.getByRole('tab', { name: t('settings.tab.scales') }));
        const field = screen.getByLabelText<HTMLInputElement>(t('settings.rightMargin'));
        const reset = () =>
            fireEvent.click(screen.getByRole('button', { name: t('settings.resetChart') }));
        const shows = (value: string) => {
            expect(field.value).toBe(value);
            expect(field.getAttribute('aria-invalid')).not.toBe('true');
        };
        enter(field, '99');
        reset();
        shows('5');
        enter(field, '99');
        push.mock.calls[0]![2].run();
        shows('10');
        // Giá trị đã lưu bằng mặc định: về mặc định vẫn trả ô về.
        actions.setChartSettings({ rightMargin: 5 });
        enter(field, '99');
        reset();
        shows('5');
    });
});

describe('ChartSettings', () => {
    it('is a modal dialog with three tabs, focus inside', () => {
        const { dialog } = open();
        expect(dialog.getAttribute('aria-modal')).toBe('true');
        expect(
            within(dialog)
                .getAllByRole('tab')
                .map((el) => el.textContent),
        ).toEqual([
            t('settings.tab.candles'),
            t('settings.tab.scales'),
            t('settings.tab.appearance'),
        ]);
        expect(dialog.contains(document.activeElement)).toBe(true);
    });

    it('a new up colour is reported', () => {
        const { onChange } = open();
        enter(hexOf('settings.upColor'), '#112233');
        expect(onChange).toHaveBeenCalledWith({ upColor: '#112233' });
    });

    it('a bad colour is not reported', () => {
        const { onChange } = open();
        enter(hexOf('settings.upColor'), 'red');
        expect(onChange).not.toHaveBeenCalled();
    });

    it('decimal places: automatic clears the setting, a digit sets it', () => {
        const { onChange } = open({ precision: 3 });
        const select = screen.getByRole('combobox', { name: t('settings.precision') });
        expect((select as HTMLSelectElement).value).toBe('3');
        enter(select, 'auto');
        expect(onChange).toHaveBeenLastCalledWith({ precision: undefined });
        enter(select, '0');
        expect(onChange).toHaveBeenLastCalledWith({ precision: 0 });
    });

    it('space after the last bar takes whole numbers from 0 to 50 only', () => {
        const { tab, onChange } = open();
        tab('settings.tab.scales');
        const field = screen.getByRole('spinbutton', { name: t('settings.rightMargin') });
        for (const bad of ['', '-1', '51', '2.5']) {
            enter(field, bad);
            expect(field.getAttribute('aria-invalid')).toBe('true');
        }
        expect(onChange).not.toHaveBeenCalled();
        enter(field, '20');
        expect(field.getAttribute('aria-invalid')).toBe('false');
        expect(onChange).toHaveBeenCalledWith({ rightMargin: 20 });
    });

    it('a refused right margin says why, linked to the field', () => {
        const { tab } = open();
        tab('settings.tab.scales');
        const field = screen.getByRole('spinbutton', { name: t('settings.rightMargin') });
        const reason = () => {
            const id = field.getAttribute('aria-describedby');
            return id === null ? null : document.getElementById(id)?.textContent;
        };
        enter(field, '2.5');
        expect(reason()).toBe(t('input.errorInteger'));
        enter(field, '60');
        expect(reason()).toBe(t('input.errorMax', { max: '50' }));
        enter(field, '20');
        expect(reason()).toBeNull();
    });

    it('reset hands focus to Close, since it turns itself off', () => {
        const { dialog } = open({ precision: 3 });
        const reset = screen.getByRole('button', { name: t('settings.resetChart') });
        reset.focus();
        fireEvent.click(reset);
        expect(document.activeElement).toBe(
            within(dialog)
                .getAllByRole('button', { name: t('settings.close') })
                .at(-1),
        );
    });

    it('reset is off until something differs from the defaults', () => {
        open();
        const reset = screen.getByRole<HTMLButtonElement>('button', {
            name: t('settings.resetChart'),
        });
        expect(reset.disabled).toBe(true);
    });

    it('switches report the new value', () => {
        const { tab, onChange } = open();
        tab('settings.tab.scales');
        fireEvent.click(screen.getByRole('checkbox', { name: t('scaleMenu.lastPrice') }));
        expect(onChange).toHaveBeenLastCalledWith({ lastPriceLine: false });
        tab('settings.tab.appearance');
        fireEvent.click(screen.getByRole('checkbox', { name: t('settings.watermark') }));
        expect(onChange).toHaveBeenLastCalledWith({ watermark: true });
        fireEvent.click(screen.getByRole('checkbox', { name: t('settings.events') }));
        expect(onChange).toHaveBeenLastCalledWith({ events: false });
    });

    it('reset, close and Escape', () => {
        const { onReset, onClose, dialog } = open({ precision: 3 });
        fireEvent.click(screen.getByRole('button', { name: t('settings.resetChart') }));
        expect(onReset).toHaveBeenCalledTimes(1);
        fireEvent.keyDown(dialog, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('arrow keys move between tabs and Tab stays inside', () => {
        const { dialog } = open();
        const first = within(dialog).getByRole('tab', { name: t('settings.tab.candles') });
        fireEvent.keyDown(first, { key: 'ArrowRight' });
        const second = within(dialog).getByRole('tab', { name: t('settings.tab.scales') });
        expect(second.getAttribute('aria-selected')).toBe('true');
        expect(document.activeElement).toBe(second);
        const stops = [...dialog.querySelectorAll<HTMLElement>('button, input, select')].filter(
            (el) => el.tabIndex >= 0,
        );
        stops.at(-1)!.focus();
        fireEvent.keyDown(stops.at(-1)!, { key: 'Tab' });
        expect(document.activeElement).toBe(stops[0]);
    });
});
