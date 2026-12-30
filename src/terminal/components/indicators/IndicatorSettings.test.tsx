// @vitest-environment happy-dom
// Dựa trên broker_intelligence `frontend/test/indicator-states.test.tsx` (`750b1eb`), các ca của hộp
// cài đặt; đã sửa: Solid, `IndicatorInstance` thật qua `patchInstance` (không mock `resolve.ts`).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { createSignal, Show } from 'solid-js';
import type { UserInfo } from '../../formula/protocol';
import { terminalT } from '../../i18n';
import {
    patchInstance,
    type IndicatorInstance,
    type IndicatorPatch,
} from '../../indicators/instance';
import { fakeUserHost, level, output, plot, ready } from '../../indicators/fakeUserHost';
import { setUserHost, setUserTracker, type DefId } from '../../indicators/user';
import { IndicatorSettings, opaque } from './IndicatorSettings';

const t = terminalT('vi');
afterEach(cleanup);

/** Hộp cài đặt trên một phiên bản giữ trong signal, mỗi lần sửa đi qua `patchInstance` như store. */
function open(defId: DefId, rest: Partial<IndicatorInstance> = {}, latest?: number) {
    const [inst, setInst] = createSignal<IndicatorInstance>({ id: `${defId}:t`, defId, ...rest });
    const [shown, setShown] = createSignal(true);
    const onPatch = vi.fn((patch: IndicatorPatch) => setInst((i) => patchInstance(i, patch)));
    const onClose = vi.fn(() => setShown(false));
    const restoreFocus = vi.fn();
    render(() => (
        <Show when={shown()}>
            <IndicatorSettings
                instance={inst()}
                onPatch={onPatch}
                onClose={onClose}
                variant="panel"
                latest={latest}
                restoreFocus={restoreFocus}
                t={t}
                locale="vi"
            />
        </Show>
    ));
    const dialog = screen.getByRole('dialog');
    const styleTab = () => {
        fireEvent.click(within(dialog).getByRole('tab', { name: t('settings.styleTab') }));
        return within(screen.getByRole('tabpanel'));
    };
    /** Đổi ở chỗ khác trong lúc hộp mở (chú giải ẩn, chuyển khung, kéo thanh chia). */
    const outside = (patch: IndicatorPatch) => setInst((i) => patchInstance(i, patch));
    return { inst, onPatch, onClose, restoreFocus, dialog, styleTab, outside };
}

/** Tên các nhóm mức đang hiện, theo thứ tự. */
const levelGroups = (dialog: HTMLElement) =>
    [...dialog.querySelectorAll('fieldset')]
        .filter((set) => set.querySelector('[aria-label^="Xoá mức"]'))
        .map((set) => set.querySelector('legend')!.textContent);

/** Gõ vào ô rồi rời ô: sự kiện `change` như trình duyệt. */
const enter = (field: HTMLElement, text: string) => {
    (field as HTMLInputElement).value = text;
    fireEvent.change(field);
};

describe('opaque', () => {
    it.each([
        ['rgba(8, 153, 129, 0.5)', '#089981'],
        ['rgb(242,54,69)', '#f23645'],
        ['#089981', '#089981'],
        ['#F23645', '#F23645'],
        ['', ''],
        ['teal', 'teal'],
        ['rgba(8, 153)', 'rgba(8, 153)'],
    ])('%j becomes %j', (input, expected) => {
        expect(opaque(input)).toBe(expected);
    });
});

describe('IndicatorSettings', () => {
    it.each([
        ['volume', ['settings.volumeUp', 'settings.volumeDown']],
        [
            'vpvr',
            [
                'settings.profileUp',
                'settings.profileDown',
                'settings.profilePoc',
                'settings.profileValueArea',
            ],
        ],
    ] as const)('%s: the style tab has its colour fields only', (defId, keys) => {
        const { styleTab, inst } = open(defId);
        const panel = styleTab();
        for (const key of keys) expect(panel.getByRole('group', { name: t(key) })).toBeTruthy();
        expect(panel.queryByRole('button', { name: t('settings.addLevel') })).toBeNull();
        const field = panel
            .getByRole('group', { name: t(keys[0]) })
            .parentElement!.querySelector<HTMLInputElement>('input.props-hex')!;
        enter(field, '#112233');
        expect(inst().colors).toEqual({ up: '#112233' });
        fireEvent.click(screen.getByRole('button', { name: t('settings.reset') }));
        expect(inst()).not.toHaveProperty('colors');
    });

    it('inputs come from the formula with their bounds', () => {
        const { dialog } = open('macd');
        expect(screen.getByRole('dialog', { name: 'MACD MACD 12 26 9' })).toBe(dialog);
        const tabs = within(dialog).getAllByRole('tab');
        expect(tabs.map((tab) => tab.textContent)).toEqual(['Tham số', 'Kiểu']);
        expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
        const panel = within(screen.getByRole('tabpanel'));
        const labels = ['Độ dài nhanh', 'Độ dài chậm', 'Làm mượt', 'Nguồn'];
        for (const label of labels) expect(panel.getByLabelText(label)).toBeTruthy();
        const fast = panel.getByLabelText<HTMLInputElement>('Độ dài nhanh');
        expect(fast.getAttribute('aria-valuemin')).toBe('1');
        expect(fast.value).toBe('12');

        // Mũi tên chuyển thẻ như mẫu tablist.
        fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' });
        expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');
        expect(document.activeElement).toBe(tabs[1]);
    });

    it('a bad entry shows the error and is not applied', () => {
        const { dialog, onPatch } = open('sma');
        const length = within(dialog).getByLabelText<HTMLInputElement>('Độ dài');
        const error = () => within(dialog).getByRole('alert').textContent;
        enter(length, '0');
        expect(error()).toBe('Nhập từ 1 trở lên');
        expect(length.getAttribute('aria-invalid')).toBe('true');
        enter(length, '2.5');
        expect(error()).toBe(t('input.errorInteger'));
        enter(length, '');
        expect(error()).toBe(t('input.errorNumber'));
        expect(onPatch).not.toHaveBeenCalled();

        enter(length, '50');
        expect(within(dialog).queryByRole('alert')).toBeNull();
        expect(onPatch).toHaveBeenCalledWith({ params: { length: 50 } });
        // Về đúng mặc định thì không còn gì để lưu.
        enter(length, '20');
        expect(onPatch).toHaveBeenLastCalledWith({ params: undefined });
    });

    it('bool and source', () => {
        const vpvr = open('vpvr');
        fireEvent.click(within(vpvr.dialog).getByLabelText(t('indicator.input.developingPoc')));
        expect(vpvr.inst().params).toEqual({ developingPoc: true });
        cleanup();

        const sma = open('sma');
        const src = within(sma.dialog).getByLabelText<HTMLSelectElement>('Nguồn');
        expect([...src.options].map((o) => o.textContent)).toEqual([
            'Mở',
            'Cao',
            'Thấp',
            'Đóng',
            'Khối lượng',
        ]);
        expect(src.value).toBe('close');
        src.value = 'volume';
        fireEvent.change(src);
        expect(sma.inst().params).toEqual({ src: 'volume' });
    });

    it('vpvr hides exclude auction and explains the estimate', () => {
        const { dialog } = open('vpvr');
        expect(within(dialog).queryByLabelText(t('indicator.input.excludeAuction'))).toBeNull();
        expect(within(dialog).getByText(t('indicators.vpvrNote'))).toBeTruthy();
        // Thẻ kiểu của VPVR chỉ có ô màu (ca "colour fields only" ở trên).
        expect(within(dialog).getAllByRole('tab')).toHaveLength(2);
        cleanup();
        expect(within(open('obv').dialog).getByText(t('settings.noInputs'))).toBeTruthy();
    });

    it('colour, width and hiding a plot patch by index', () => {
        const { inst, styleTab } = open('bbands');
        const panel = styleTab();
        const basis = within(panel.getByRole('group', { name: 'Đường cơ sở' }));
        fireEvent.click(
            within(basis.getByRole('group', { name: 'Màu Đường cơ sở' })).getByRole('button', {
                name: t('colour.red'),
            }),
        );
        expect(inst().plots).toEqual({ '1': { color: '#EF4444' } });
        fireEvent.click(
            within(basis.getByRole('group', { name: 'Độ dày nét Đường cơ sở' })).getByRole(
                'button',
                { name: '3' },
            ),
        );
        fireEvent.click(basis.getByRole('checkbox', { name: 'Hiện Đường cơ sở' }));
        expect(inst().plots).toEqual({ '1': { color: '#EF4444', width: 3, hidden: true } });
        // Hex sai không ghi gì; hex đúng ghi dạng của bảng màu.
        const hex = basis.getByLabelText<HTMLInputElement>(t('style.hex'));
        enter(hex, 'xanh');
        expect(hex.getAttribute('aria-invalid')).toBe('true');
        enter(hex, '#12abef');
        expect(inst().plots?.['1']?.color).toBe('#12ABEF');

        const band = within(panel.getByRole('group', { name: 'Dải' }));
        const opacity = band.getByRole<HTMLInputElement>('slider', { name: 'Độ mờ Dải' });
        expect(opacity.value).toBe('8');
        enter(opacity, '40');
        expect(inst().fills).toEqual({ '0': { opacity: 0.4 } });
    });

    it('the width buttons show the engine default when no width is stored', () => {
        const { styleTab } = open('sma');
        const widths = within(styleTab().getByRole('group', { name: /^Độ dày nét/ }));
        const pressed = () =>
            widths
                .getAllByRole('button')
                .filter((b) => b.getAttribute('aria-pressed') === 'true')
                .map((b) => b.getAttribute('aria-label'));
        // Bề dày engine vẽ khi không ai đặt (`DEFAULT_LINE_STYLE` của `@merix/chart`) là 2px.
        expect(pressed()).toEqual(['2']);
        fireEvent.click(widths.getByRole('button', { name: '3' }));
        expect(pressed()).toEqual(['3']);
    });

    it('levels: edit, add and remove write the whole list', () => {
        const { inst, styleTab } = open('rsi');
        const panel = styleTab();
        // Tiêu đề của công thức đi theo mức.
        expect(panel.getByRole('group', { name: 'Quá mua' })).toBeTruthy();
        enter(panel.getByLabelText('Giá trị mức 1'), '75');
        expect(inst().levels).toEqual([
            { value: 75, color: '#64748B', dash: 'dashed' },
            { value: 50, color: '#64748B', dash: 'dotted' },
            { value: 30, color: '#64748B', dash: 'dashed' },
        ]);
        const oversold = within(panel.getByRole('group', { name: 'Quá bán' }));
        const dash = oversold.getByLabelText<HTMLSelectElement>(t('style.lineStyle'));
        dash.value = 'solid';
        fireEvent.change(dash);
        fireEvent.click(oversold.getByRole('checkbox', { name: 'Hiện Quá bán' }));
        expect(inst().levels![2]).toEqual({ value: 30, color: '#64748B', hidden: true });
        // Vẫn ba mức: tiêu đề theo chỉ số, kể cả mức vừa đổi giá trị (70 → 75).
        expect(levelGroups(screen.getByRole('tabpanel'))).toEqual(['Quá mua', 'Giữa', 'Quá bán']);

        // Bỏ một mức: 30 khớp giá trị, 75 lấy tên cùng chỉ số vì "Overbought" còn trống.
        fireEvent.click(panel.getByRole('button', { name: 'Xoá mức 50' }));
        expect(inst().levels!.map((level) => level.value)).toEqual([75, 30]);
        expect(levelGroups(screen.getByRole('tabpanel'))).toEqual(['Quá mua', 'Quá bán']);
    });

    it('formula titles show in the UI language; short names stay as they are', () => {
        const panel = open('rsi').styleTab();
        expect(panel.getByRole('group', { name: 'Quá mua' })).toBeTruthy();
        expect(panel.getByRole('group', { name: 'RSI' })).toBeTruthy();
        expect(panel.queryByRole('group', { name: 'Overbought' })).toBeNull();
        cleanup();
        // Mức ±100 của CCI dùng khoá riêng của mức; dải Bollinger vẫn là "Dải trên".
        open('cci').styleTab();
        expect(levelGroups(screen.getByRole('tabpanel'))).toEqual([
            'Mức trên',
            'Mức 0',
            'Mức dưới',
        ]);
        cleanup();
        expect(open('bbands').styleTab().getByRole('group', { name: 'Dải trên' })).toBeTruthy();
        cleanup();
        const en = terminalT('en');
        render(() => (
            <IndicatorSettings
                instance={{ id: 'rsi:t', defId: 'rsi' }}
                onPatch={() => {}}
                onClose={() => {}}
                variant="panel"
                latest={undefined}
                restoreFocus={() => {}}
                t={en}
                locale="en"
            />
        ));
        fireEvent.click(screen.getByRole('tab', { name: en('settings.styleTab') }));
        const english = within(screen.getByRole('tabpanel'));
        expect(english.getByRole('group', { name: 'Overbought' })).toBeTruthy();
        expect(english.getByRole('checkbox', { name: 'Show Oversold' })).toBeTruthy();
    });

    it('an added level is titled by value and starts beside the last one', () => {
        const { inst, styleTab } = open('rsi');
        const panel = styleTab();
        fireEvent.click(panel.getByRole('button', { name: t('settings.addLevel') }));
        expect(inst().levels!.map((level) => level.value)).toEqual([70, 50, 30, 30]);
        expect(panel.getByLabelText<HTMLInputElement>('Giá trị mức 4').value).toBe('30');
        expect(levelGroups(screen.getByRole('tabpanel'))).toEqual([
            'Quá mua',
            'Giữa',
            'Quá bán',
            'Quá bán',
        ]);
    });

    it('the first level of an overlay starts at the value on the chart, not at 0', () => {
        const sma = open('sma', {}, 1234.567);
        fireEvent.click(sma.styleTab().getByRole('button', { name: t('settings.addLevel') }));
        expect(sma.inst().levels).toEqual([{ value: 1235, color: '#64748B' }]);
        cleanup();
        // Ô chưa có số đọc (chưa có nến): 0.
        const empty = open('sma');
        fireEvent.click(empty.styleTab().getByRole('button', { name: t('settings.addLevel') }));
        expect(empty.inst().levels).toEqual([{ value: 0, color: '#64748B' }]);
        cleanup();
        // Dao động đã bỏ hết mức, chưa có giá trị: mức đầu của công thức, không phải giá.
        const rsi = open('rsi', { levels: [] });
        fireEvent.click(rsi.styleTab().getByRole('button', { name: t('settings.addLevel') }));
        expect(rsi.inst().levels).toEqual([{ value: 70, color: '#64748B' }]);
    });

    it('cancel restores what the dialog edits and keeps changes made elsewhere', () => {
        const { inst, onPatch, onClose, dialog, outside } = open('sma', {
            hidden: true,
            plots: { '0': { width: 2 } },
        });
        enter(within(dialog).getByLabelText('Độ dài'), '50');
        expect(inst().params).toEqual({ length: 50 });
        // Trong lúc hộp mở: chú giải hiện lại, chuyển khung, kéo thanh chia.
        outside({ hidden: undefined, pane: 'own', height: 0.3 });
        fireEvent.click(within(dialog).getByRole('button', { name: t('settings.cancel') }));
        expect(onPatch).toHaveBeenLastCalledWith({
            params: undefined,
            plots: { '0': { width: 2 } },
            levels: undefined,
            fills: undefined,
        });
        expect(inst()).toEqual({
            id: 'sma:t',
            defId: 'sma',
            pane: 'own',
            height: 0.3,
            plots: { '0': { width: 2 } },
        });
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('cancel with no edits writes nothing', () => {
        const { onPatch, onClose, dialog } = open('rsi', { levels: [{ value: 80 }] });
        fireEvent.click(within(dialog).getByRole('button', { name: t('settings.cancel') }));
        expect(onPatch).not.toHaveBeenCalled();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('reset clears a refused draft even when the value does not change', () => {
        const { dialog, styleTab } = open('sma', { plots: { '0': { width: 3 } } });
        const length = () => within(dialog).getByLabelText<HTMLInputElement>('Độ dài');
        enter(length(), '0');
        expect(within(dialog).getByRole('alert')).toBeTruthy();
        fireEvent.click(within(dialog).getByRole('button', { name: t('settings.reset') }));
        expect(within(dialog).queryByRole('alert')).toBeNull();
        expect(length().value).toBe('20');
        expect(length().getAttribute('aria-invalid')).toBe('false');

        // Thẻ đang mở được giữ qua lần dựng lại.
        const panel = styleTab();
        fireEvent.click(
            within(panel.getByRole('group', { name: 'Màu SMA' })).getByRole('button', {
                name: t('colour.red'),
            }),
        );
        fireEvent.click(within(dialog).getByRole('button', { name: t('settings.reset') }));
        const style = within(dialog).getByRole('tab', { name: t('settings.styleTab') });
        expect(style.getAttribute('aria-selected')).toBe('true');
    });

    it('reset clears the overrides and is disabled when nothing changed', () => {
        const { inst, onPatch, dialog, styleTab } = open('sma', { hidden: true });
        const reset = within(dialog).getByRole<HTMLButtonElement>('button', {
            name: t('settings.reset'),
        });
        expect(reset.disabled).toBe(true);
        fireEvent.click(
            within(styleTab().getByRole('group', { name: 'Màu SMA' })).getByRole('button', {
                name: t('colour.red'),
            }),
        );
        expect(reset.disabled).toBe(false);
        fireEvent.click(reset);
        expect(onPatch).toHaveBeenLastCalledWith({
            params: undefined,
            plots: undefined,
            levels: undefined,
            fills: undefined,
        });
        // Ẩn không phải kiểu của hộp cài đặt: giữ nguyên.
        expect(inst()).toEqual({ id: 'sma:t', defId: 'sma', hidden: true });
        expect(reset.disabled).toBe(true);

        // Done chỉ đóng.
        fireEvent.click(within(dialog).getByRole('button', { name: t('settings.done') }));
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('focus moves in and back', async () => {
        const opener = document.createElement('button');
        document.body.append(opener);
        opener.focus();
        const { dialog, restoreFocus, onClose } = open('rsi');
        expect(document.activeElement).toBe(dialog);
        fireEvent.keyDown(dialog, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
        await Promise.resolve();
        expect(restoreFocus).toHaveBeenCalledTimes(1);
        opener.remove();

        // Nút × cũng đóng.
        const again = open('rsi');
        fireEvent.click(within(again.dialog).getByRole('button', { name: t('settings.close') }));
        expect(again.onClose).toHaveBeenCalledTimes(1);
    });

    it('closing while something else took the focus leaves it there', async () => {
        const { dialog, restoreFocus, onClose } = open('rsi');
        const drawer = document.createElement('div');
        drawer.tabIndex = -1;
        document.body.append(drawer);
        const done = within(dialog).getByRole('button', { name: t('settings.done') });
        done.focus();
        fireEvent.click(done);
        expect(onClose).toHaveBeenCalledTimes(1);
        // Ngăn kéo vừa mở nhận tiêu điểm trong cùng lượt hộp đóng (thẻ điện thoại, Alt+I).
        drawer.focus();
        await Promise.resolve();
        expect(restoreFocus).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(drawer);
        drawer.remove();
    });

    it('a user indicator shows its own name, inputs and part names', () => {
        const inputs = [
            { name: 'span', type: { kind: 'int' }, defaultValue: 9, span: { start: 0, end: 0 } },
        ] as ReturnType<typeof ready>['inputs'];
        // 'Signal' và 'Overbought' có trong từ điển của chỉ báo dựng sẵn: chữ của tác giả giữ nguyên.
        const sample = output({ plots: [plot('Signal', [1])], levels: [level(70)] });
        setUserHost(fakeUserHost({ 'custom:a': ready({ inputs, sample }) }).host);
        try {
            const { dialog, onPatch, styleTab } = open('custom:a');
            expect(within(dialog).getByRole('heading').textContent!.trim()).toBe('My line');
            enter(within(dialog).getByRole('spinbutton'), '12');
            expect(onPatch).toHaveBeenLastCalledWith({ params: { span: 12 } });
            styleTab();
            expect([...dialog.querySelectorAll('legend')].map((each) => each.textContent)).toEqual([
                'Signal',
                'Overbought',
            ]);
        } finally {
            setUserHost(null);
        }
    });

    it('styles a line of a user indicator by its title', () => {
        const sample = output({ plots: [plot('A', [1]), plot('A', [1])] });
        setUserHost(fakeUserHost({ 'custom:a': ready({ sample }) }).host);
        try {
            const { inst, styleTab } = open('custom:a');
            const second = styleTab().getAllByRole('group', { name: 'Màu A' })[1]!;
            fireEvent.click(within(second).getByRole('button', { name: t('colour.red') }));
            expect(Object.keys(inst().plots!)).toEqual(['2:A']);
        } finally {
            setUserHost(null);
        }
    });

    it('editing one level keeps the colours the formula gave the others', () => {
        // Canvas giả đọc lại màu như trình duyệt: tên và màu đục thành `#rrggbb`, có alpha thì `rgba()`,
        // chuỗi không phải màu thì giữ giá trị cũ.
        const known: Record<string, string> = {
            red: '#ff0000',
            '#0f0': '#00ff00',
            '#0000ff80': 'rgba(0, 0, 255, 0.5)',
        };
        let current = '#000000';
        const context = {
            get fillStyle() {
                return current;
            },
            set fillStyle(next: string) {
                current =
                    known[next] ?? (/^#[0-9a-f]{6}$/i.test(next) ? next.toLowerCase() : current);
            },
        };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
        const colours = ['red', '#0f0', '#0000ff80', 'nocolour', '#445566'];
        const sample = output({ levels: colours.map((color, i) => level(i, color)) });
        setUserHost(fakeUserHost({ 'custom:a': ready({ sample }) }).host);
        try {
            const { inst, styleTab } = open('custom:a');
            enter(styleTab().getAllByRole('spinbutton')[0]!, '70');
            expect(inst().levels).toEqual([
                { value: 70, color: '#ff0000' },
                { value: 1, color: '#00ff00' },
                { value: 2, color: '#0000ff' },
                { value: 3, color: '#64748b' },
                { value: 4, color: '#445566' },
            ]);
        } finally {
            setUserHost(null);
            vi.restoreAllMocks();
        }
    });

    /** Mở hộp của `defId` khi host biết về nó như `info`. */
    const withUser = (info: UserInfo, run: () => void) => {
        setUserHost(fakeUserHost({ 'custom:a': info, 'lib:42': info }).host);
        try {
            run();
        } finally {
            setUserHost(null);
        }
    };

    it('a loading indicator shows no fields', () => {
        withUser({ state: 'loading', rev: 0, name: null }, () => {
            const { dialog, onPatch, onClose } = open('lib:42', { params: { length: 9 } });
            expect(within(dialog).getByRole('heading').textContent!.trim()).toBe(
                t('indicator.user.loading'),
            );
            expect(within(dialog).queryByRole('tab')).toBeNull();
            // Về mặc định lúc này là xoá thứ người dùng không nhìn thấy.
            expect(within(dialog).queryByRole('button', { name: t('settings.reset') })).toBeNull();
            expect(within(dialog).getByRole('status').textContent).toBe(
                t('indicator.user.loading'),
            );
            fireEvent.click(within(dialog).getByRole('button', { name: t('settings.close') }));
            expect(onClose).toHaveBeenCalledTimes(1);
            expect(onPatch).not.toHaveBeenCalled();
        });
        cleanup();
        withUser({ state: 'failed', rev: 1, name: 'Của An', reason: 'removed' }, () => {
            const { dialog } = open('lib:42');
            expect(within(dialog).getByRole('heading').textContent!.trim()).toBe('Của An');
            expect(within(dialog).getByRole('status').textContent).toBe(t('legend.user.removed'));
        });
    });

    it('user inputs patch parameters', () => {
        const span = { start: 0, end: 0 };
        const inputs = [
            // Tên trùng từ điển của chỉ báo dựng sẵn: vẫn là chữ của tác giả.
            { name: 'length', type: { kind: 'int' }, defaultValue: 9, title: 'Số phiên', span },
            { name: 'source', type: { kind: 'series' }, defaultValue: 'close', span },
            { name: 'mode', type: { kind: 'string' }, defaultValue: 'nhanh', span },
        ] as ReturnType<typeof ready>['inputs'];
        withUser(ready({ inputs }), () => {
            const { dialog, inst } = open('custom:a');
            enter(within(dialog).getByRole('spinbutton', { name: 'Số phiên' }), '12');
            enter(within(dialog).getByRole('combobox', { name: 'source' }), 'high');
            const text = within(dialog).getByRole('textbox', { name: 'mode' }) as HTMLInputElement;
            expect(text.value).toBe('nhanh');
            enter(text, 'chậm');
            expect(inst().params).toEqual({ length: 12, source: 'high', mode: 'chậm' });
            enter(text, 'nhanh');
            expect(inst().params).toEqual({ length: 12, source: 'high' });
        });
    });

    it('says whose indicator it is and what it is based on', () => {
        const origin = { slug: 'rsi_plus', version: '1.2.0', author: 'an' };
        const basedOn = { name: '<b>RSI</b>', version: '1.0.0', author: 'binh' };
        withUser(ready({ origin, basedOn }), () => {
            const { dialog } = open('lib:42');
            const lines = [...dialog.querySelectorAll('.settings-origin')].map(
                (each) => each.textContent,
            );
            expect(lines).toEqual(['của @an · 1.2.0', 'Dựa trên <b>RSI</b> 1.0.0 của @binh']);
        });
        cleanup();
        withUser(ready(), () => {
            open('custom:a');
            expect(document.querySelector('.settings-origin')).toBeNull();
        });
        cleanup();
        withUser(ready({ server: true, hidden: true }), () => {
            const { dialog } = open('lib:42');
            expect(dialog.querySelector('.settings-origin')!.textContent).toBe(
                t('indicator.user.server'),
            );
        });
    });

    it('the style tab lists what the last run drew, not only what the sample has', () => {
        const drawn = output({
            plots: [plot('Line', [1]), plot('Only on real bars', [1])],
            levels: [level(70)],
        });
        withUser(ready(), () => {
            const [real, setReal] = createSignal<typeof drawn | null>(null);
            const patch = vi.fn();
            render(() => (
                <IndicatorSettings
                    instance={{ id: 'custom:a:t', defId: 'custom:a' }}
                    output={real()}
                    onPatch={patch}
                    onClose={() => {}}
                    variant="panel"
                    t={t}
                    locale="vi"
                />
            ));
            fireEvent.click(screen.getByRole('tab', { name: t('settings.styleTab') }));
            const legends = () =>
                [...document.querySelectorAll('legend')].map((each) => each.textContent);
            expect(legends()).toEqual(['Line']);
            setReal(drawn);
            expect(legends()).toEqual(['Line', 'Only on real bars', 'Overbought']);
            const group = screen.getByRole('group', { name: 'Màu Only on real bars' });
            fireEvent.click(within(group).getByRole('button', { name: t('colour.red') }));
            expect(Object.keys(patch.mock.calls[0]![0].plots)).toEqual(['1:Only on real bars']);
        });
    });

    /** `userInfo` theo dõi được như trong trang; trả hàm báo có chỉ báo khác vừa đổi. */
    const tracked = () => {
        const [version, setVersion] = createSignal(0);
        setUserTracker(version);
        return () => void setVersion((n) => n + 1);
    };
    /** Đang gõ dở: chữ đã ở trong ô, chưa có sự kiện `change`. */
    const half = (field: HTMLElement, text: string) => {
        (field as HTMLInputElement).value = text;
        return () => (field as HTMLInputElement).value;
    };

    it('half-typed inputs survive news about another indicator', () => {
        const span = { start: 0, end: 0 };
        const inputs = [
            { name: 'length', type: { kind: 'int' }, defaultValue: 9, min: 1, span },
            { name: 'mode', type: { kind: 'string' }, defaultValue: 'nhanh', span },
        ] as ReturnType<typeof ready>['inputs'];
        withUser(ready({ inputs }), () => {
            const news = tracked();
            try {
                const { dialog } = open('custom:a');
                const number = within(dialog).getByRole('spinbutton', { name: 'length' });
                const typed = [
                    half(number, '12'),
                    half(within(dialog).getByRole('textbox', { name: 'mode' }), 'chậ'),
                ];
                news();
                expect(typed.map((read) => read())).toEqual(['12', 'chậ']);
                // Số bị từ chối cùng lời báo cũng ở lại.
                enter(number, '0');
                news();
                expect((number as HTMLInputElement).value).toBe('0');
                expect(within(dialog).getByRole('alert')).toBeTruthy();
            } finally {
                setUserTracker(null);
            }
        });
    });

    it('half-typed styles survive a crosshair move, built-in indicators included', () => {
        // Mỗi lần rê chuột, chú giải đọc lại: prop `output` báo đổi dù vẫn là kết quả ấy.
        const drawn = output({ plots: [plot('Line', [1])], levels: [level(70)] });
        withUser(ready(), () => {
            for (const [defId, real] of [
                ['rsi', undefined],
                ['custom:a', drawn],
            ] as const) {
                const [move, setMove] = createSignal(0);
                render(() => (
                    <IndicatorSettings
                        instance={{ id: `${defId}:t`, defId }}
                        output={(move(), real)}
                        onPatch={() => {}}
                        onClose={() => {}}
                        variant="panel"
                        t={t}
                        locale="vi"
                    />
                ));
                fireEvent.click(screen.getByRole('tab', { name: t('settings.styleTab') }));
                const hex = document.querySelector<HTMLInputElement>('.props-hex')!;
                enter(hex, 'đỏ');
                const value = half(screen.getAllByRole('spinbutton')[0]!, '6');
                setMove(1);
                expect(hex.value).toBe('đỏ');
                expect(screen.getByText(t('style.hexInvalid'))).toBeTruthy();
                expect(value()).toBe('6');
                cleanup();
            }
        });
    });

    it('a crosshair move does not work the whole style tab out again', () => {
        const drawn = output({ plots: [plot('Line', [1])] });
        const reads = vi.fn(() => drawn.plots);
        const real = { ...drawn };
        Object.defineProperty(real, 'plots', { get: reads });
        withUser(ready(), () => {
            const [move, setMove] = createSignal(0);
            render(() => (
                <IndicatorSettings
                    instance={{ id: 'custom:a:t', defId: 'custom:a' }}
                    output={(move(), real)}
                    onPatch={() => {}}
                    onClose={() => {}}
                    variant="panel"
                    t={t}
                    locale="vi"
                />
            ));
            fireEvent.click(screen.getByRole('tab', { name: t('settings.styleTab') }));
            const before = reads.mock.calls.length;
            expect(before).toBeGreaterThan(0);
            setMove(1);
            expect(reads).toHaveBeenCalledTimes(before);
        });
    });

    it('focus stays in the dialog when the fields give way to a status line', () => {
        const inputs = [
            {
                name: 'length',
                type: { kind: 'int' },
                defaultValue: 9,
                span: { start: 0, end: 0 },
            },
        ] as ReturnType<typeof ready>['inputs'];
        const fake = fakeUserHost({ 'custom:a': ready({ inputs }) });
        setUserHost(fake.host);
        const news = tracked();
        try {
            const { dialog, onClose } = open('custom:a');
            within(dialog).getByRole('spinbutton').focus();
            fake.change('custom:a', { state: 'loading', rev: 2, name: 'My line' });
            news();
            expect(within(dialog).getByRole('status')).toBeTruthy();
            expect(document.activeElement).toBe(dialog);
            fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
            expect(onClose).toHaveBeenCalledTimes(1);
        } finally {
            setUserTracker(null);
            setUserHost(null);
        }
    });

    it('text of the author is kept apart from the words around it', () => {
        const span = { start: 0, end: 0 };
        const inputs = [
            { name: 'length', type: { kind: 'int' }, defaultValue: 9, title: 'א', span },
            { name: 'on', type: { kind: 'bool' }, defaultValue: true, title: 'ב', span },
            { name: 'src', type: { kind: 'series' }, defaultValue: 'close', title: 'ג', span },
            { name: 'mode', type: { kind: 'string' }, defaultValue: 'x', title: 'ד', span },
        ] as ReturnType<typeof ready>['inputs'];
        withUser(ready({ name: 'שם', inputs }), () => {
            const { dialog } = open('custom:a');
            expect([...dialog.querySelectorAll('bdi')].map((each) => each.textContent)).toEqual([
                'שם',
                'א',
                'ב',
                'ג',
                'ד',
            ]);
        });
    });
});
