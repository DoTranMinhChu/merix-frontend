// @vitest-environment happy-dom
import { createStore } from 'solid-js/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { SYNC_EVENT } from '../../../account/announce';
import type { AlertFire, AlertView } from '../../../tools/types';
import type { Workbench } from '../../formula/protocol';
import { alertsT, alertsVi } from '../../i18n/alerts';
import { fakeUserHost, ready } from '../../indicators/fakeUserHost';
import { setUserHost } from '../../indicators/user';
import { AlertsPanel, type AlertsPanelProps } from './AlertsPanel';
import type { AlertDraft } from './types';

const t = alertsT('vi');

const api = vi.hoisted(() => ({
    alerts: vi.fn(),
    fires: vi.fn(),
    createAlert: vi.fn(),
    updateAlert: vi.fn(),
    deleteAlert: vi.fn(),
}));
vi.mock('../../../tools/client', () => ({ createToolsClient: () => api }));

const day = (iso: string) => Date.parse(`${iso}T00:00:00+07:00`);
const bars = vi.hoisted(() => ({ basis: null as string | null, close: 40, broken: false }));
vi.mock('../../data/merixBars', () => ({
    BASIS_CHANGED: 'BASIS_CHANGED',
    forgetDailyHistory: vi.fn(),
    dailyHistory: () => ({
        ensure: async () => {
            if (bars.broken) throw Object.assign(new Error('x'), { code: 'BACKEND_UNREACHABLE' });
        },
        priceBasis: bars.basis,
        unit: 'VND',
        bars: () =>
            ['2026-12-28', '2026-12-29'].map((iso) => ({ time: day(iso), close: bars.close })),
    }),
}));

const VIEW: AlertView = {
    alertId: '5',
    symbol: 'FPT',
    kind: 'PRICE',
    condition: 'CROSS_UP',
    level: 47.05,
    params: {},
    plotId: null,
    label: 'Giá đóng cửa',
    repeat: false,
    expiresOn: null,
    message: '',
    state: 'ACTIVE',
    stopReason: null,
    checkedSession: '2026-12-29',
    waitingForPrices: false,
    indicator: null,
    lastFire: null,
};
const ok = (data: unknown) => ({ ok: true, data });
const refuse = (code: string, status = 400) => ({ ok: false, status, code });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const serverTarget = vi.fn();
/** `rev` của mọi công thức; `moved` là host báo nó vừa đổi. */
const live = { rev: 1, listeners: new Set<(defId: string) => void>() };
const moved = (rev: number) => {
    live.rev = rev;
    for (const tell of live.listeners) tell('custom:d1');
};
const host = {
    serverTarget,
    info: () => ({ state: 'loading', rev: live.rev, name: null }),
    onChange: (cb: (defId: string) => void) => {
        live.listeners.add(cb);
        return () => live.listeners.delete(cb);
    },
};
const MINE = { params: { n: 3 }, name: 'Của tôi' };
const FORMULA: AlertDraft = {
    kind: 'FORMULA',
    symbol: 'FPT',
    target: { ...MINE, defId: 'custom:preview', source: 'plot(close)' },
};
const openSymbol = vi.fn();
let n = 0;
const asked = (draft: AlertDraft) => ({ ...draft, n: ++n });
const PRICE: AlertDraft = { kind: 'PRICE', symbol: 'FPT', priceBasis: null, level: 47.05 };
const SMA: AlertDraft = {
    kind: 'INDICATOR',
    symbol: 'FPT',
    priceBasis: null,
    target: { defId: 'sma', params: { length: 20 }, name: 'SMA 20' },
    rev: 0,
    plotId: 'ma',
    name: 'SMA 20',
    daily: true,
};
/** Bản nháp đang nằm trên biểu đồ: chỉ có `rev`, mã thì phải hỏi host. */
const DRAFT = { ...SMA, target: { ...MINE, defId: 'custom:d1' }, rev: 1, name: MINE.name } as const;

function open(patch: Partial<AlertsPanelProps> = {}) {
    const [props, setProps] = createStore<AlertsPanelProps>({
        locale: 'vi',
        signedIn: true,
        draft: null,
        symbol: 'VNM',
        lastClose: () => 40,
        loadHost: async () => host as unknown as Workbench,
        openSymbol,
        ...patch,
    });
    const view = render(() => <AlertsPanel {...props} />);
    return { ...view, setProps };
}
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
/** Nút trên một dòng: tên của nó kèm mã và mô tả, để nghe riêng vẫn hiểu. */
const onRow = (action: string, symbol = 'FPT') =>
    screen.getByRole<HTMLButtonElement>('button', {
        name: (name) => name.startsWith(`${action}: ${symbol}`),
    });
const level = () => screen.getByLabelText<HTMLInputElement>(t('alerts.form.levelVND'));
const save = () => fireEvent.submit(document.querySelector('form')!);
const text = () => document.body.textContent;

beforeEach(() => {
    for (const each of [...Object.values(api), serverTarget, openSymbol]) each.mockReset();
    // Bản sao: kho của Solid sửa thẳng vào đối tượng nhận được.
    api.alerts.mockResolvedValue(ok([{ ...VIEW }]));
    api.fires.mockResolvedValue(ok([]));
    api.deleteAlert.mockResolvedValue(ok(null));
    serverTarget.mockResolvedValue({ target: { source: 'plot(close)' }, hidden: false });
    Object.assign(bars, { basis: null, close: 40, broken: false });
    live.rev = 1;
    document.documentElement.dataset.account = '3';
    // Như trang biểu đồ: thiếu gốc của terminal thì `account/boot` nạp thêm lời nhắc của các trang khác,
    // và chunk ấy có thể về khi file test này đã xong.
    document.body.id = 'terminal-root';
    history.replaceState(null, '', '/chart/FPT?tf=1W');
    sessionStorage.clear();
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    delete document.documentElement.dataset.account;
});

describe('setting an alert', () => {
    it('the price of the chart becomes an alert at the top of the list', async () => {
        bars.basis = '2026-12-01T00:00:00Z';
        open({ draft: asked({ ...PRICE, priceBasis: '2026-12-01T00:00:00Z' }) });
        await settle();
        expect(level().value).toBe('47.05');
        expect(text()).toContain('Giá đóng cửa gần nhất: 40.00.');
        // Mức đang trên giá: chờ giá cắt lên.
        const condition = screen.getByLabelText<HTMLSelectElement>(t('alerts.form.condition'));
        expect(condition.value).toBe('CROSS_UP');
        fireEvent.input(level(), { target: { value: '38' } });
        expect(condition.value).toBe('CROSS_DOWN');
        expect(text()).not.toContain('hơn 50%');
        fireEvent.input(level(), { target: { value: '47,050' } });
        expect(text()).toContain('hơn 50%');
        // Rời ô: phẩy đã đọc là dấu chia nghìn thì viết lại cho thấy.
        fireEvent.change(level());
        expect(level().value).toBe('47050');
        fireEvent.input(level(), { target: { value: '38,5' } });
        fireEvent.change(level());
        expect(level().value).toBe('38.5');

        api.createAlert.mockResolvedValue(
            ok({ ...VIEW, alertId: '6', symbol: 'FPT', level: 38.5 }),
        );
        save();
        await settle();
        expect(api.createAlert).toHaveBeenCalledWith(
            expect.objectContaining({
                symbol: 'FPT',
                level: 38.5,
                condition: 'CROSS_DOWN',
                priceBasis: '2026-12-01T00:00:00Z',
            }),
        );
        expect(document.querySelector('form')).toBeNull();
        expect(screen.getAllByRole('listitem')[0]!.textContent).toContain('38.50');
        expect(sessionStorage.length).toBe(0);
    });

    it('a level typed key by key keeps its decimal mark, and an empty one is refused', async () => {
        // Từ bảng lệnh: chưa lấy mức nào ở biểu đồ, nên mốc giá là của lịch sử mà biểu mẫu hiện.
        bars.basis = 'shown';
        open({ draft: asked({ kind: 'PRICE', symbol: 'FPT', level: null }) });
        await settle();
        save();
        await settle();
        expect(level().getAttribute('aria-invalid')).toBe('true');
        expect(api.createAlert).not.toHaveBeenCalled();
        api.createAlert.mockResolvedValue(refuse('RUNNER_UNAVAILABLE', 503));
        for (const typed of ['47,05', '47.05']) {
            fireEvent.input(level(), { target: { value: '' } });
            for (const key of typed) {
                const value = level().value + key;
                fireEvent.input(level(), { target: { value } });
                expect(level().value).toBe(value);
            }
            save();
            await settle();
            expect(api.createAlert).toHaveBeenLastCalledWith(
                expect.objectContaining({ level: 47.05, priceBasis: 'shown' }),
            );
        }
        expect(level().type).toBe('text');
    });

    it('a half-typed end date is refused, not saved as no end date', async () => {
        open({ draft: asked(PRICE) });
        await settle();
        const date = screen.getByLabelText<HTMLInputElement>(t('alerts.form.expiresOn'));
        // Trình duyệt cho giá trị rỗng khi mới gõ ngày mà chưa có tháng.
        const badInput = vi.spyOn(date, 'validity', 'get');
        badInput.mockReturnValue({ badInput: true } as ValidityState);
        save();
        await settle();
        expect(api.createAlert).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toBe(alertsVi['alerts.problem.expiresOn']);
        expect(document.activeElement).toBe(date);
        badInput.mockRestore();
        api.createAlert.mockResolvedValue(ok(VIEW));
        save();
        await settle();
        expect(api.createAlert).toHaveBeenCalledWith(expect.objectContaining({ expiresOn: null }));
    });

    it('a failed save keeps the form', async () => {
        open({ draft: asked(SMA) });
        await settle();
        const note = screen.getByLabelText<HTMLTextAreaElement>(t('alerts.form.message'));
        fireEvent.input(note, { target: { value: 'xem lại' } });
        for (const [code, status] of [
            ['RUNNER_UNAVAILABLE', 503],
            ['NOT_CAUSAL', 400],
            ['NETWORK', 0],
        ] as const) {
            api.createAlert.mockResolvedValueOnce(refuse(code, status));
            save();
            await settle();
            expect(screen.getByRole('alert').textContent).not.toContain(code);
            expect(note.isConnected && note.value).toBe('xem lại');
            expect(button(t('alerts.form.save')).disabled).toBe(false);
        }
        // Công thức không lấy được thì chưa gửi gì.
        serverTarget.mockResolvedValueOnce({ ok: false, reason: 'offline', diagnostics: [] });
        save();
        await settle();
        expect(api.createAlert).toHaveBeenCalledTimes(3);
        expect(screen.getByRole('alert').textContent).toContain('chưa tải được');

        api.createAlert.mockResolvedValueOnce(ok(VIEW));
        save();
        await settle();
        expect(api.createAlert).toHaveBeenLastCalledWith(
            expect.objectContaining({
                kind: 'INDICATOR',
                target: { source: 'plot(close)' },
                params: { length: 20 },
                plotId: 'ma',
                level: null,
                message: 'xem lại',
            }),
        );
        expect(document.querySelector('form')).toBeNull();
    });

    it('the limit says how many and where to remove one', async () => {
        api.alerts.mockResolvedValue(
            ok([
                VIEW,
                { ...VIEW, alertId: '6', kind: 'FORMULA', condition: null, level: null },
                { ...VIEW, alertId: '7', state: 'FIRED' },
            ]),
        );
        open({ draft: asked(PRICE) });
        await settle();
        api.createAlert.mockResolvedValueOnce(refuse('ALERT_LIMIT', 409));
        save();
        await settle();
        const said = screen.getByRole('alert').textContent!;
        expect(said).toContain('50 cảnh báo');
        expect(said).toContain('ngay bên dưới');
        expect(said).toContain('Bạn đang có 3 cảnh báo, 1 có chỉ báo hoặc công thức.');
        expect(screen.getAllByRole('listitem')).toHaveLength(3);
        // Xoá một cái rồi lưu ngay: lệnh xoá đang chờ hoàn tác phải tới máy chủ trước.
        fireEvent.click(screen.getAllByRole('button', { name: /^Xoá:/ })[2]!);
        const order: string[] = [];
        api.deleteAlert.mockImplementationOnce(async () => (order.push('delete'), ok(null)));
        api.createAlert.mockImplementationOnce(async () => (order.push('create'), ok(VIEW)));
        save();
        await settle();
        expect(order).toEqual(['delete', 'create']);
    });

    it('adjusted prices: the level is reviewed against the new close and sent with the new basis', async () => {
        open({ draft: asked({ ...PRICE, priceBasis: 'old' }) });
        await settle();
        Object.assign(bars, { basis: 'new', close: 8 });
        api.createAlert.mockResolvedValueOnce(refuse('BASIS_CHANGED', 409));
        save();
        await settle();
        expect(api.createAlert.mock.lastCall![0].priceBasis).toBe('old');
        expect(screen.getByRole('alert').textContent).toBe(alertsVi['alerts.error.BASIS_CHANGED']);
        expect(text()).toContain('Giá đóng cửa gần nhất: 8.00.');
        expect(text()).toContain('hơn 50%');
        api.createAlert.mockResolvedValueOnce(ok(VIEW));
        fireEvent.input(level(), { target: { value: '9,41' } });
        save();
        await settle();
        expect(api.createAlert.mock.lastCall![0]).toMatchObject({ level: 9.41, priceBasis: 'new' });
    });

    it('a line shows the level of the coming session, and one from another timeframe says why it cannot be saved', async () => {
        const anchors = [
            { time: day('2026-12-28'), price: 39 },
            { time: day('2026-12-29'), price: 40 },
        ];
        const line: AlertDraft = {
            kind: 'DRAWING',
            symbol: 'FPT',
            priceBasis: null,
            geometry: { anchors, flat: false, log: false },
            name: 'Đường xu hướng',
            daily: true,
        };
        const { setProps } = open({ draft: asked(line) });
        await settle();
        expect(text()).toContain('khoảng 41.00');
        expect(screen.getByLabelText<HTMLSelectElement>('Điều kiện').value).toBe('CROSS_UP');
        setProps('draft', asked({ ...line, daily: false }));
        await settle();
        expect(text()).toContain(alertsVi['alerts.problem.weekly']);
        expect(text()).not.toContain('khoảng 41.00');
        expect(button(t('alerts.form.save')).disabled).toBe(true);
        save();
        await settle();
        expect(api.createAlert).not.toHaveBeenCalled();
    });

    it('an indicator in its own pane starts with a level, one over the prices with the close', async () => {
        const { setProps } = open({ draft: asked(SMA) });
        await settle();
        const against = () => screen.getByLabelText<HTMLSelectElement>(t('alerts.form.against'));
        expect(against().value).toBe('close');
        const rsi = { defId: 'rsi', params: {}, name: 'RSI 14' } as const;
        setProps('draft', asked({ ...SMA, target: rsi, name: 'RSI 14' } as AlertDraft));
        await settle();
        expect(against().value).toBe('level');
        save();
        await settle();
        expect(text()).toContain(alertsVi['alerts.problem.level']);
        expect(document.activeElement).toBe(screen.getByLabelText(t('alerts.form.level')));
        expect(text()).not.toContain(alertsVi['alerts.form.against.total']);
    });

    it('a running total has nothing to be compared with, and says what to do instead', async () => {
        const { host: loaded } = fakeUserHost({
            'lib:7': ready({ name: 'Tổng', overlay: false, runningTotal: true }),
            'lib:8': ready({ name: 'Giá bình quân', overlay: true, runningTotal: true }),
        });
        setUserHost(loaded);
        const { setProps } = open();
        const show = async (defId: 'obv' | 'lib:7' | 'lib:8') => {
            const target = { defId, params: {}, name: defId };
            setProps('draft', asked({ ...SMA, target, name: defId } as AlertDraft));
            await settle();
        };
        const against = () => screen.queryByLabelText<HTMLSelectElement>(t('alerts.form.against'));
        for (const defId of ['obv', 'lib:7'] as const) {
            await show(defId);
            expect(against()).toBeNull();
            expect(text()).toContain(alertsVi['alerts.form.totalOnly']);
            expect(text()).toContain('filter(obv > sma(obv, 20))');
            expect(button(t('alerts.form.save')).disabled).toBe(true);
            save();
            await settle();
            expect(api.createAlert).not.toHaveBeenCalled();
        }
        // Nằm trên giá thì cùng đơn vị với giá: còn so được với giá đóng cửa.
        await show('lib:8');
        expect([...against()!.options].map((option) => option.value)).toEqual(['close']);
        expect(text()).toContain(alertsVi['alerts.form.against.total']);
        api.createAlert.mockResolvedValue(refuse('ALERT_LEVEL_CUMULATIVE'));
        save();
        await settle();
        expect(api.createAlert.mock.lastCall![0]).toMatchObject({ level: null });
        // Của bản ẩn thì chỉ máy chủ biết.
        expect(text()).toContain(alertsVi['alerts.error.ALERT_LEVEL_CUMULATIVE']);
        setUserHost(null);
    });

    it('the page has its own button for a price alert on the chart in use', async () => {
        const { setProps } = open();
        await settle();
        setProps('symbol', 'HPG');
        fireEvent.click(button('Đặt cảnh báo giá cho HPG'));
        await settle();
        expect(document.querySelector('form h3')!.textContent).toContain('HPG');
        expect(document.activeElement).toBe(level());
        expect(text()).toContain(alertsVi['alerts.form.adjusts']);
        expect(screen.queryByRole('button', { name: /^Đặt cảnh báo giá cho/ })).toBeNull();
    });

    it('a draft on the chart that changed since the button was pressed is never saved under the old name', async () => {
        const saveButton = () => button(t('alerts.form.save'));
        const changedText = alertsVi['alerts.error.changed'];
        const { setProps, unmount } = open({ draft: asked(DRAFT) });
        await settle();
        expect(saveButton().disabled).toBe(false);
        // Host báo trong lúc biểu mẫu đang mở: nói ngay, không chờ bấm lưu.
        moved(2);
        expect(screen.getByRole('alert').textContent).toBe(changedText);
        expect(saveButton().disabled).toBe(true);
        save();
        await settle();
        expect(api.createAlert).not.toHaveBeenCalled();
        // Bấm lại ở biểu đồ.
        setProps('draft', asked({ ...DRAFT, rev: 2 }));
        await settle();
        expect(text()).not.toContain(changedText);
        expect(saveButton().disabled).toBe(false);
        // Đổi đúng lúc đang lấy mã để gửi.
        serverTarget.mockImplementationOnce(async () => {
            live.rev = 3;
            return { target: { source: 'plot(open)' }, hidden: false };
        });
        save();
        await settle();
        expect(api.createAlert).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toBe(changedText);
        // Mở lại trang này cũng không lấy mã mới cho tên cũ.
        unmount();
        open();
        await settle();
        expect(saveButton().disabled).toBe(true);
        expect(text()).toContain(changedText);
        cleanup();
        expect(live.listeners.size).toBe(0);
    });

    it('a published version is fixed, so a reload of it changes nothing', async () => {
        const target = { defId: 'lib:42', params: {}, name: 'Sóng' } as const;
        serverTarget.mockResolvedValue({ target: { versionId: 42 }, hidden: true });
        api.createAlert.mockResolvedValue(ok(VIEW));
        open({ draft: asked({ ...DRAFT, target }) });
        await settle();
        moved(5);
        save();
        await settle();
        expect(api.createAlert).toHaveBeenCalledWith(
            expect.objectContaining({ target: { versionId: 42 } }),
        );
    });

    it('every request from the chart moves the focus into the form, the same one twice too', async () => {
        const { setProps } = open({ draft: asked(PRICE) });
        await settle();
        for (let time = 0; time < 2; time++) {
            document.querySelector<HTMLElement>('[role="tab"]')!.focus();
            setProps('draft', asked(PRICE));
            await settle();
            expect(document.querySelector('form')!.contains(document.activeElement)).toBe(true);
            expect(screen.queryByRole('group')).toBeNull();
        }
        // Yêu cầu được dọn đi thì biểu mẫu đang mở vẫn là nó.
        const shown = document.querySelector('form');
        setProps('draft', null);
        await settle();
        expect(document.querySelector('form')).toBe(shown);
    });

    it('a half-filled form is only replaced when the reader says so', async () => {
        const { setProps, unmount } = open({ draft: asked(PRICE) });
        await settle();
        const note = () => screen.getByLabelText<HTMLTextAreaElement>(t('alerts.form.message'));
        fireEvent.input(note(), { target: { value: 'viết dở' } });
        setProps('draft', asked({ ...PRICE, level: 50 }));
        await settle();
        expect(note().value).toBe('viết dở');
        expect(document.activeElement).toBe(button(t('alerts.ask.keep')));
        fireEvent.click(button(t('alerts.ask.keep')));
        expect(screen.queryByRole('group')).toBeNull();
        expect(document.querySelector('form')!.contains(document.activeElement)).toBe(true);
        expect(level().value).toBe('47.05');

        // Sửa một cảnh báo khác cũng hỏi như vậy.
        fireEvent.click(onRow(t('alerts.edit')));
        expect(note().value).toBe('viết dở');
        fireEvent.click(button(t('alerts.ask.discard')));
        await settle();
        expect(note().value).toBe('');
        expect(document.querySelector('form')!.textContent).toContain('Sửa');

        // Bản dở của lần mở trước, còn trong phiên của thẻ, cũng không mất vì một yêu cầu mới.
        setProps('draft', asked(PRICE));
        await settle();
        fireEvent.input(note(), { target: { value: 'dở lần hai' } });
        unmount();
        open({ draft: asked({ ...PRICE, level: 60 }) });
        await settle();
        expect(note().value).toBe('dở lần hai');
        expect(document.activeElement).toBe(button(t('alerts.ask.keep')));
        // Lưu xong bản dở thì tới lượt yêu cầu đang chờ.
        api.createAlert.mockResolvedValueOnce(ok({ ...VIEW, alertId: '8' }));
        save();
        await settle();
        expect(level().value).toBe('60.00');
        expect(screen.queryByRole('group')).toBeNull();
    });
});

describe('the list', () => {
    it('a stopped alert explains itself', async () => {
        const stopped = (stopReason: AlertView['stopReason'], alertId: string): AlertView => ({
            ...VIEW,
            alertId,
            symbol: `S${alertId}`,
            state: 'STOPPED',
            stopReason,
            expiresOn: stopReason === 'EXPIRED' ? '2026-12-24' : null,
        });
        api.alerts.mockResolvedValue(
            ok([stopped('REMOVED', '1'), stopped('FAILED', '2'), stopped('EXPIRED', '3')]),
        );
        open();
        await settle();
        const [removed, failed, expired] = screen.getAllByRole('listitem');
        expect(removed!.textContent).toContain('Đã dừng');
        expect(removed!.textContent).toContain('gỡ khỏi MERIX');
        // Không bật lại được thì không mời: chỉ còn mở mã và xoá.
        expect(within(removed!).getAllByRole('button')).toHaveLength(2);
        expect(failed!.textContent).toContain('chạy quá lâu');
        api.updateAlert.mockResolvedValue(ok({ ...VIEW, alertId: '2', symbol: 'S2' }));
        fireEvent.click(onRow('Thử lại', 'S2'));
        await settle();
        expect(api.updateAlert).toHaveBeenCalledWith('2', { state: 'ACTIVE' });
        expect(failed!.isConnected ? failed!.textContent : text()).toContain('Đang theo dõi');

        fireEvent.click(within(expired!).getByRole('button', { name: /^Đặt hạn mới/ }));
        await settle();
        fireEvent.input(screen.getByLabelText(t('alerts.form.expiresOn')), {
            target: { value: '' },
        });
        save();
        await settle();
        expect(api.updateAlert).toHaveBeenLastCalledWith('3', { state: 'ACTIVE', expiresOn: null });
    });

    it('waiting for adjusted prices is said calmly', async () => {
        api.alerts.mockResolvedValue(ok([{ ...VIEW, waitingForPrices: true }]));
        open();
        await settle();
        expect(text()).toContain('Đang chờ giá điều chỉnh');
        expect(text()).toContain('bạn không cần làm gì');
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('deleting can be undone', async () => {
        open();
        await settle();
        vi.useFakeTimers();
        fireEvent.click(onRow('Xoá'));
        expect(text()).toContain('Đã xoá cảnh báo trên FPT.');
        expect(document.activeElement).toBe(button(t('alerts.undo')));
        await vi.advanceTimersByTimeAsync(5_900);
        fireEvent.click(button(t('alerts.undo')));
        await vi.advanceTimersByTimeAsync(10_000);
        expect(api.deleteAlert).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(onRow('Xoá'));

        fireEvent.click(onRow('Xoá'));
        await vi.advanceTimersByTimeAsync(6_000);
        expect(api.deleteAlert).toHaveBeenCalledExactlyOnceWith('5');
        expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    });

    it('a delete that is still waiting is sent when the page or the panel closes', async () => {
        const { unmount } = open();
        await settle();
        fireEvent.click(onRow('Xoá'));
        unmount();
        expect(api.deleteAlert).toHaveBeenCalledExactlyOnceWith('5');

        open();
        await settle();
        fireEvent.click(onRow('Xoá'));
        window.dispatchEvent(new Event('pagehide'));
        expect(api.deleteAlert).toHaveBeenCalledTimes(2);
    });

    it('a delete the server refused brings the alert back', async () => {
        open();
        await settle();
        api.deleteAlert.mockResolvedValue(refuse('NETWORK', 0));
        fireEvent.click(onRow('Xoá'));
        window.dispatchEvent(new Event('pagehide'));
        await settle();
        expect(onRow('Xoá')).toBeTruthy();
        expect(screen.getByRole('alert').textContent).toContain('Mất kết nối');
    });

    it('a delete refused because the session ended does not hide the alert after signing in again', async () => {
        open();
        await settle();
        api.deleteAlert.mockResolvedValue(refuse('signIn', 401));
        fireEvent.click(onRow('Xoá'));
        window.dispatchEvent(new Event('pagehide'));
        await settle();
        expect(text()).toContain(alertsVi['alerts.error.SIGN_IN_REQUIRED']);
        // Đăng nhập lại ở thẻ khác rồi quay về.
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(onRow('Xoá')).toBeTruthy();
    });

    it('an indicator name is shown as text', async () => {
        const name = '<img src=x onerror=alert(1)>';
        api.alerts.mockResolvedValue(
            ok([
                {
                    ...VIEW,
                    kind: 'INDICATOR',
                    level: null,
                    label: name,
                    message: '<b>nhắn</b>',
                    indicator: { slug: 'x', version: '1.0.0', name },
                },
            ]),
        );
        open();
        await settle();
        expect(text()).toContain(`cắt lên “${name}”`);
        expect(text()).toContain('<b>nhắn</b>');
        expect(document.querySelector('img, li b')).toBeNull();
    });

    it('pausing changes only this alert, and an edit sends only what changed', async () => {
        open();
        await settle();
        api.updateAlert.mockResolvedValueOnce(ok({ ...VIEW, state: 'PAUSED' }));
        fireEvent.click(onRow('Tạm dừng'));
        await settle();
        expect(api.updateAlert).toHaveBeenCalledWith('5', { state: 'PAUSED' });
        fireEvent.click(onRow('Sửa'));
        await settle();
        bars.basis = 'later';
        fireEvent.input(level(), { target: { value: '48' } });
        api.updateAlert.mockResolvedValueOnce(ok({ ...VIEW, state: 'PAUSED', level: 48 }));
        save();
        await settle();
        expect(api.updateAlert).toHaveBeenLastCalledWith('5', { level: 48, priceBasis: null });
        expect(text()).toContain('48.00');
        fireEvent.click(button('Mở FPT trên biểu đồ'));
        expect(openSymbol).toHaveBeenCalledWith('FPT');
    });

    it('an alert is edited in its own row, and the typed text outlives the list', async () => {
        const other = { ...VIEW, alertId: '6', symbol: 'HPG' };
        api.alerts.mockResolvedValue(ok([VIEW, other]));
        open();
        await settle();
        const row = (at: number) => screen.getAllByRole('listitem')[at]!;
        const form = () => document.querySelector('form');
        fireEvent.click(onRow('Sửa', 'HPG'));
        await settle();
        expect(row(1).contains(form())).toBe(true);
        expect(row(0).textContent).toContain('Đang theo dõi');
        fireEvent.click(button(t('alerts.form.close')));
        expect(form()).toBeNull();
        expect(document.activeElement).toBe(onRow('Sửa', 'HPG'));

        fireEvent.click(onRow('Sửa', 'HPG'));
        await settle();
        fireEvent.input(level(), { target: { value: '51' } });
        api.updateAlert.mockResolvedValueOnce(refuse('signIn', 401));
        save();
        await settle();
        expect(screen.queryAllByRole('listitem')).toHaveLength(0);
        expect(level().value).toBe('51');
        expect(document.activeElement).toBe(form());
        expect(screen.getByRole('link', { name: t('alerts.signIn') }).className).toBe(
            'btn btn-secondary',
        );
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
        expect(level().value).toBe('51');
        api.updateAlert.mockResolvedValueOnce(ok({ ...other, level: 51 }));
        save();
        await settle();
        expect(form()).toBeNull();
        expect(row(1).textContent).toContain('51.00');

        fireEvent.click(onRow('Sửa', 'HPG'));
        await settle();
        fireEvent.input(level(), { target: { value: '52' } });
        const fired = screen.getByRole('tab', { name: t('alerts.tab.fires') });
        fired.focus();
        fireEvent.click(fired);
        await settle();
        // Biểu mẫu lên đầu trang nhưng không giành tiêu điểm của nút vừa bấm.
        expect(document.activeElement).toBe(fired);
        fireEvent.click(screen.getByRole('tab', { name: t('alerts.tab.list') }));
        await settle();
        expect(level().value).toBe('52');
    });

    it('the form of a row deleted elsewhere moves up and keeps the focus', async () => {
        const other = { ...VIEW, alertId: '6', symbol: 'HPG' };
        api.alerts.mockResolvedValueOnce(ok([{ ...VIEW }, other]));
        open();
        await settle();
        fireEvent.click(onRow('Sửa', 'HPG'));
        await settle();
        level().focus();
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(screen.getAllByRole('listitem')).toHaveLength(1);
        expect(document.activeElement).toBe(document.querySelector('form'));
    });

    it('a lost connection while editing does not point at the row the form covers', async () => {
        open();
        await settle();
        fireEvent.click(onRow('Sửa'));
        await settle();
        fireEvent.input(level(), { target: { value: '51' } });
        api.updateAlert.mockResolvedValueOnce(refuse('NETWORK', 0));
        save();
        await settle();
        expect(screen.getByRole('alert').textContent).toBe(t('alerts.error.unsureEdit'));
    });

    it('the head of the list says how many and up to which session, once', async () => {
        const late = { ...VIEW, alertId: '7', symbol: 'HPG', checkedSession: '2026-12-25' };
        api.alerts.mockResolvedValue(
            ok([VIEW, { ...VIEW, alertId: '6', kind: 'FORMULA', condition: null }, late]),
        );
        open();
        await settle();
        expect(text()).toContain('3/50 cảnh báo, 1/20 có chỉ báo hoặc công thức.');
        expect(text().split('Đã xét tới phiên 29/12/2026.')).toHaveLength(2);
        expect(screen.getAllByRole('listitem')[2]!.textContent).toContain('phiên 25/12/2026');
    });

    it('what happened is listed with its session and price', async () => {
        const fire: AlertFire = {
            alertId: '5',
            session: '2026-12-24',
            close: 47.3,
            level: 47.05,
        };
        const known = { ...fire, condition: 'CROSS_DOWN', alertLevel: 47.05 };
        api.fires.mockResolvedValue(ok([known, fire, { ...fire, alertId: '99' }]));
        open();
        await settle();
        expect(api.fires).not.toHaveBeenCalled();
        const tab = screen.getByRole('tab', { name: t('alerts.tab.fires') });
        fireEvent.click(tab);
        await settle();
        const rows = screen.getAllByRole('listitem');
        // Cảnh báo đã xoá ở thẻ khác thì lần báo của nó cũng không còn.
        expect(rows).toHaveLength(2);
        for (const part of ['FPT', '24/12/2026', 'Giá đóng cửa 47.30, mức 47.05'])
            expect(rows[0]!.textContent).toContain(part);
        // Điều kiện của lúc báo, không phải của cảnh báo bây giờ; lần báo cũ thì không đoán.
        expect(rows[0]!.textContent).toContain('Giá đóng cửa cắt xuống 47.05');
        expect(rows[1]!.textContent).toContain('Giá đóng cửa thoả điều kiện đặt lúc đó');
        expect(rows[1]!.textContent).not.toContain('cắt lên');
    });

    it('a list that did not load can be tried again', async () => {
        api.alerts.mockResolvedValueOnce(refuse('BACKEND_UNREACHABLE', 503));
        open();
        await settle();
        expect(text()).toContain(alertsVi['alerts.loadFailed']);
        fireEvent.click(button(t('alerts.retry')));
        await settle();
        expect(screen.getAllByRole('listitem')).toHaveLength(1);
    });
});

describe('who is looking', () => {
    const link = (name: string) => screen.getByRole<HTMLAnchorElement>('link', { name });
    const NEXT = '/account/sign-in?next=' + encodeURIComponent('/chart/FPT?tf=1W');

    it.each([
        ['from the editor', FORMULA],
        ['from the chart', DRAFT],
    ])('guests are invited to sign in and keep their draft, %s', async (_from, draft) => {
        delete document.documentElement.dataset.account;
        const { unmount } = open({ signedIn: false, draft: asked(draft) });
        await settle();
        expect(api.alerts).not.toHaveBeenCalled();
        expect(text()).toContain(alertsVi['alerts.guest']);
        expect(link(t('alerts.signInToSave')).getAttribute('href')).toBe(NEXT);
        const note = screen.getByLabelText(t('alerts.form.message'));
        fireEvent.input(note, { target: { value: 'của khách' } });
        await settle();
        unmount();

        // Đăng nhập xong, bản xem trước của trình soạn không còn: vẫn lưu được công thức đã giữ.
        document.documentElement.dataset.account = '3';
        live.rev = 0;
        serverTarget.mockResolvedValue({ ok: false, reason: 'missing', diagnostics: [] });
        api.createAlert.mockResolvedValueOnce(ok(VIEW));
        open();
        await settle();
        save();
        await settle();
        expect(api.createAlert).toHaveBeenCalledWith(
            expect.objectContaining({
                kind: draft.kind,
                label: 'Của tôi',
                message: 'của khách',
                params: { n: 3 },
                target: { source: 'plot(close)' },
            }),
        );
    });

    it('a guest without a draft only sees why and where to sign in', async () => {
        open({ signedIn: false });
        await settle();
        expect(link(t('alerts.signIn')).getAttribute('href')).toBe(NEXT);
        expect(document.querySelector('form, [role="tablist"]')).toBeNull();
    });

    it('the closing-price note is always there', async () => {
        const note = alertsVi['alerts.note'];
        for (const patch of [
            {},
            { draft: asked(PRICE) },
            { signedIn: false },
            { signedIn: false, draft: asked(SMA) },
        ]) {
            const { unmount } = open(patch);
            await settle();
            expect(text().split(note)).toHaveLength(2);
            // Biểu mẫu cuộn lên đầu khi mở: câu này phải ở trong nó.
            const form = document.querySelector('form');
            if (form) expect(form.textContent).toContain(note);
            unmount();
        }
    });

    it('switching accounts in another tab never shows the old list', async () => {
        open({ draft: asked(PRICE) });
        await settle();
        expect(screen.getAllByRole('listitem')).toHaveLength(1);
        window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: { type: 'accountChanged' } }));
        expect(screen.queryAllByRole('listitem')).toHaveLength(0);
        expect(document.querySelector('form')).toBeNull();
        expect(button(t('alerts.reload'))).toBeTruthy();
        // Khách vừa đăng nhập ở thẻ khác thì gặp lại bản đang điền sau khi tải lại.
        expect(sessionStorage.length).toBe(1);
        cleanup();

        // Không nghe được sự kiện thì câu trả lời của máy chủ nói điều đó, kể cả giữa lúc đang xem.
        open();
        await settle();
        fireEvent.click(onRow('Xoá'));
        api.alerts.mockResolvedValue(refuse('ACCOUNT_MISMATCH', 401));
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(screen.queryAllByRole('listitem')).toHaveLength(0);
        expect(text()).toContain(alertsVi['alerts.accountChanged']);
        cleanup();
        expect(api.deleteAlert).not.toHaveBeenCalled();
    });

    it('an ended session hides the list and offers to sign in', async () => {
        api.alerts.mockResolvedValue(refuse('signIn', 401));
        open();
        await settle();
        expect(text()).toContain(alertsVi['alerts.error.SIGN_IN_REQUIRED']);
        expect(link(t('alerts.signIn')).getAttribute('href')).toBe(NEXT);
    });

    it('a session that ends while saving keeps the form, and a later save works', async () => {
        open({ draft: asked(PRICE) });
        await settle();
        api.createAlert.mockResolvedValueOnce(refuse('signIn', 401));
        save();
        await settle();
        // Chỉ trong bảng: lời nhắc tải lại của cả trang, do bài thử trước gây ra, có thể hiện muộn.
        const panel = within(screen.getByRole('region', { name: t('alerts.title') }));
        expect(panel.getAllByRole('alert')).toHaveLength(1);
        expect(screen.queryAllByRole('listitem')).toHaveLength(0);
        expect(link(t('alerts.signIn')).getAttribute('href')).toBe(NEXT);
        expect(level().value).toBe('47.05');
        // Đăng nhập lại ở thẻ khác rồi bấm lưu lần nữa.
        api.createAlert.mockResolvedValueOnce(ok(VIEW));
        save();
        await settle();
        expect(document.querySelector('form')).toBeNull();
        expect(screen.getAllByRole('listitem')).toHaveLength(1);
        expect(panel.queryByRole('alert')).toBeNull();
    });
});
