import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LineGeometry } from '@merix/analysis';
import type { Bar } from '@merix/chart';
import { compile, run } from '@merix/formula';
import type { AlertView } from '../../tools/types';
import type { AlertDraft } from '../components/tools/types';
import {
    alertInput,
    alertPatch,
    conditionToward,
    describeAlert,
    describeFire,
    describePast,
    dropForm,
    explainState,
    formOf,
    isFar,
    keepForm,
    keptForm,
    levelText,
    nextLevel,
    TOTAL_EXAMPLE,
    type AlertForm,
    type AlertPrices,
} from './alerts';

const FORM: AlertForm = {
    condition: null,
    level: '',
    against: 'close',
    repeat: false,
    expiresOn: '',
    message: '',
};
const BASIS = '2026-12-01T00:00:00.000000Z';
const PRICES: AlertPrices = { basis: BASIS, last: 40, session: '2026-12-29', line: null };
const PRICE: AlertDraft = { kind: 'PRICE', symbol: 'FPT', level: null };
const LINE: LineGeometry = {
    anchors: [
        { time: Date.UTC(2026, 10, 2) - 7 * 3_600_000, price: 40 },
        { time: Date.UTC(2026, 10, 3) - 7 * 3_600_000, price: 41 },
    ],
    flat: false,
    log: false,
};
const DRAWING: AlertDraft = {
    kind: 'DRAWING',
    symbol: 'FPT',
    priceBasis: BASIS,
    geometry: LINE,
    name: 'Đường xu hướng',
    daily: true,
};
const target = { defId: 'rsi', params: { length: 14 }, name: 'RSI 14' } as const;
const RSI: AlertDraft = {
    kind: 'INDICATOR',
    symbol: 'FPT',
    priceBasis: BASIS,
    target,
    rev: 0,
    plotId: 'rsi',
    name: 'RSI 14',
    daily: true,
};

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
const input = (draft: AlertDraft, form: Partial<AlertForm> = {}, prices = {}) =>
    alertInput(draft, { ...FORM, ...form }, { ...PRICES, ...prices }, 'vi');

describe('describing an alert', () => {
    it('every kind reads naturally in both languages', () => {
        const cases: [Partial<AlertView>, string, string][] = [
            [{}, 'Giá đóng cửa cắt lên 47,05', 'Closing price crosses above 47.05'],
            [{ condition: 'CROSS' }, 'Giá đóng cửa cắt 47,05', 'Closing price crosses 47.05'],
            [
                { condition: 'BELOW', level: 1234.5 },
                'Giá đóng cửa thấp hơn 1.234,50',
                'Closing price is below 1,234.50',
            ],
            [
                { kind: 'DRAWING', level: null, label: 'MA', condition: 'CROSS_DOWN' },
                'Giá đóng cửa cắt xuống “MA”',
                'Closing price crosses below “MA”',
            ],
            [
                { kind: 'INDICATOR', level: null, label: 'SMA 20', condition: 'ABOVE' },
                'Giá đóng cửa cao hơn “SMA 20”',
                'Closing price is above “SMA 20”',
            ],
            [
                { kind: 'INDICATOR', level: 70, label: 'RSI 14' },
                'RSI 14 cắt lên 70,00',
                'RSI 14 crosses above 70.00',
            ],
            [
                { kind: 'FORMULA', level: null, condition: null, label: 'X' },
                '“X” thoả điều kiện',
                '“X” meets its condition',
            ],
        ];
        for (const [patch, vi, en] of cases) {
            expect(describeAlert({ ...VIEW, ...patch }, 'vi')).toBe(vi);
            expect(describeAlert({ ...VIEW, ...patch }, 'en')).toBe(en);
        }
    });

    it('the level of an indicator is not shown beside the closing price', () => {
        const fire = { session: '2026-12-24', close: 66.1, level: 70 };
        expect(describeFire(fire, 'INDICATOR', 'vi')).toBe('Giá đóng cửa 66,10');
        expect(describeFire(fire, 'PRICE', 'vi')).toBe('Giá đóng cửa 66,10, mức 70,00');
    });

    it('what happened before a change keeps the condition and the level it had', () => {
        const edited: AlertView = {
            ...VIEW,
            kind: 'INDICATOR',
            label: 'RSI 14',
            condition: 'CROSS_DOWN',
            level: 80,
        };
        const fire = { session: '2026-12-10', close: 47.05, level: 71.3 };
        const known = { ...fire, condition: 'CROSS_UP', alertLevel: 70 } as const;
        expect(describePast(known, edited, 'vi')).toBe('RSI 14 cắt lên 70,00');
        const line = { ...fire, condition: 'ABOVE', alertLevel: null } as const;
        expect(describePast(line, edited, 'vi')).toBe('Giá đóng cửa cao hơn “RSI 14”');
        // Lần báo cũ không ghi lại điều kiện: không nói gì theo cảnh báo của hôm nay.
        for (const old of [fire, { ...fire, condition: null, alertLevel: null }]) {
            expect(describePast(old, edited, 'vi')).toBe('“RSI 14” thoả điều kiện đặt lúc đó');
            expect(describePast(old, VIEW, 'en')).toBe(
                'Closing price met the condition set at that time',
            );
        }
        const formula = { kind: 'FORMULA', label: 'X' } as const;
        expect(describePast({ ...fire, level: null }, formula, 'vi')).toBe('“X” thoả điều kiện');

        const last = (lastFire: AlertView['lastFire']) =>
            explainState({ ...edited, lastFire }, 'vi');
        expect(last(known)).toContain(
            'giá đóng cửa 47,05, theo điều kiện lúc đó: RSI 14 cắt lên 70,00.',
        );
        for (const same of [fire, { ...known, condition: 'CROSS_DOWN', alertLevel: 80 } as const])
            expect(last(same)).toMatch(/phiên 10\/12\/2026, giá đóng cửa 47,05\.$/);
    });

    it('a level keeps its digits, up to four', () => {
        expect(['47,00', '9,411', '0,0012']).toEqual(
            [47, 9.411, 0.00123].map((level) => levelText(level, 'vi')),
        );
    });

    it('says what a stopped alert needs, and is calm about waiting', () => {
        const stopped = (stopReason: AlertView['stopReason']) =>
            explainState({ ...VIEW, state: 'STOPPED', stopReason, expiresOn: '2026-12-24' }, 'vi');
        expect(stopped('REMOVED')).toContain('gỡ khỏi MERIX');
        expect(stopped('FAILED')).toContain('Thử lại');
        // Chỉ chỉ báo so với một mức mới có thể dừng vì cộng dồn.
        expect(stopped('FAILED')).not.toContain('OBV');
        const level = {
            ...VIEW,
            kind: 'INDICATOR',
            state: 'STOPPED',
            stopReason: 'FAILED',
        } as const;
        expect(explainState(level, 'vi')).toContain('OBV');
        expect(explainState({ ...level, level: null }, 'vi')).not.toContain('OBV');
        expect(stopped('DELISTED')).toContain('FPT đã huỷ niêm yết');
        expect(stopped('EXPIRED')).toContain('24/12/2026');
        expect(stopped('NEW' as 'EXPIRED')).toContain('không còn được xét');
        const waiting = explainState({ ...VIEW, waitingForPrices: true }, 'vi');
        expect(waiting).toContain('vài ngày');
        expect(waiting).toContain('29/12/2026');
    });
});

it('the formula offered instead of a running total runs, and ignores where the prices start', () => {
    const { program, diagnostics } = compile(TOTAL_EXAMPLE);
    expect(diagnostics).toEqual([]);
    const close = Array.from({ length: 120 }, (_, i) => 50 + Math.sin(i / 5) * 4);
    const volume = close.map((_, i) => 1_000 + ((i * 37) % 211));
    const tail = (from: number) => {
        const cut = close.slice(from);
        const bars = { open: cut, high: cut, low: cut, close: cut, volume: volume.slice(from) };
        return run(program!, { bars }).filter!.slice(-40);
    };
    expect(new Set(tail(0)).size).toBe(2);
    expect(tail(30)).toEqual(tail(0));
});

describe('what is sent for a new alert', () => {
    it('47,05 and 47.05 are read the reader’s way', () => {
        for (const locale of ['vi', 'en'] as const)
            for (const level of ['47,05', '47.05', ' 47,05 '])
                expect(alertInput(PRICE, { ...FORM, level }, PRICES, locale)).toMatchObject({
                    input: { level: 47.05, condition: 'CROSS_UP', label: expect.any(String) },
                });
        // Ba chữ số sau dấu: mỗi ngôn ngữ một nghĩa.
        expect(input(PRICE, { level: '47.050' })).toMatchObject({ input: { level: 47050 } });
        expect(alertInput(PRICE, { ...FORM, level: '47.050' }, PRICES, 'en')).toMatchObject({
            input: { level: 47.05 },
        });
        for (const level of ['', 'abc', '4,7,1'])
            expect(input(PRICE, { level })).toEqual({
                problems: { level: 'alerts.problem.level' },
            });
        expect(input(PRICE, { level: '-3' })).toEqual({
            problems: { level: 'alerts.problem.positive' },
        });
    });

    it('a line from the chart keeps its price basis', () => {
        expect(input(DRAWING, {}, { line: 38 })).toEqual({
            input: {
                symbol: 'FPT',
                kind: 'DRAWING',
                condition: 'CROSS_DOWN',
                level: null,
                priceBasis: BASIS,
                geometry: LINE,
                target: null,
                params: {},
                plotId: null,
                label: 'Đường xu hướng',
                repeat: false,
                expiresOn: null,
                message: '',
            },
        });
        // Mã chưa từng điều chỉnh là `null`; chưa biết mốc thì không gửi bừa `null`.
        expect(input(DRAWING, {}, { basis: null })).toMatchObject({ input: { priceBasis: null } });
        expect(input(DRAWING, {}, { basis: undefined })).toEqual({
            problems: { prices: 'alerts.problem.prices' },
        });
    });

    it('a draft from a weekly chart cannot be saved and says why', () => {
        for (const draft of [DRAWING, RSI])
            expect(input({ ...draft, daily: false } as AlertDraft)).toEqual({
                problems: { daily: 'alerts.problem.weekly' },
            });
    });

    it('an indicator is compared with the close or with a level', () => {
        expect(input(RSI, {}, { basis: undefined })).toMatchObject({
            input: { level: null, plotId: 'rsi', condition: 'CROSS', params: { length: 14 } },
        });
        // Mức của chỉ báo được âm, và không theo phía của giá.
        expect(input(RSI, { against: 'level', level: '-5,5' })).toMatchObject({
            input: { level: -5.5, condition: 'CROSS', priceBasis: BASIS },
        });
    });

    it('a formula decides by itself', () => {
        const handed = { ...target, source: 'filter(close > open)' };
        expect(input({ kind: 'FORMULA', symbol: 'FPT', target: handed })).toMatchObject({
            input: { condition: null, level: null, geometry: null, plotId: null, label: 'RSI 14' },
        });
    });

    it('a name is cleaned to what the server accepts', () => {
        const named = (name: string) => input({ ...DRAWING, name } as AlertDraft);
        expect(named('A\u202eB\n')).toMatchObject({ input: { label: 'AB' } });
        expect(named(' \u200b')).toMatchObject({ input: { label: 'Không tên' } });
        expect(named('ă'.repeat(300))).toMatchObject({ input: { label: 'ă'.repeat(120) } });
    });

    it('a last session in the past and a long note are refused', () => {
        const wrong = { level: '40', expiresOn: '2026-12-29', message: 'x'.repeat(201) };
        expect(input(PRICE, wrong)).toEqual({
            problems: {
                expiresOn: 'alerts.problem.expiresOn',
                message: 'alerts.problem.message',
            },
        });
        const right = { level: '40', expiresOn: '2026-12-30', message: ' a\r\nb ' };
        expect(input(PRICE, right)).toMatchObject({
            input: { condition: 'CROSS', expiresOn: '2026-12-30', message: 'a\nb' },
        });
    });
});

describe('what is sent for a change', () => {
    const patch = (alert: AlertView, form: Partial<AlertForm>, prices = {}) =>
        alertPatch(alert, { ...formOf(alert, 'vi'), ...form }, { ...PRICES, ...prices }, 'vi');

    it('only what changed is sent, and a level brings its price basis', () => {
        expect(patch(VIEW, {}, { basis: undefined })).toEqual({ patch: {} });
        expect(patch(VIEW, { level: '48', message: 'x' })).toEqual({
            patch: { level: 48, priceBasis: BASIS, message: 'x' },
        });
        expect(patch(VIEW, { level: '48' }, { basis: undefined })).toEqual({
            problems: { prices: 'alerts.problem.prices' },
        });
        const until = { ...VIEW, expiresOn: '2027-01-29' };
        expect(patch(until, { expiresOn: '', repeat: true, condition: 'BELOW' })).toEqual({
            patch: { expiresOn: null, repeat: true, condition: 'BELOW' },
        });
    });

    it('saving one that is done or expired watches again', () => {
        expect(patch({ ...VIEW, state: 'FIRED' }, {})).toEqual({ patch: { state: 'ACTIVE' } });
        expect(patch({ ...VIEW, state: 'PAUSED' }, { level: '48' })).not.toHaveProperty(
            'patch.state',
        );
        const expired: AlertView = {
            ...VIEW,
            state: 'STOPPED',
            stopReason: 'EXPIRED',
            expiresOn: '2026-12-24',
        };
        expect(patch(expired, {})).toEqual({
            problems: { expiresOn: 'alerts.problem.expiresOn' },
        });
        expect(patch(expired, { expiresOn: '' })).toEqual({
            patch: { state: 'ACTIVE', expiresOn: null },
        });
    });
});

it('the condition starts on the side the level is on, and a far level is noticed', () => {
    expect([41, 39, 40, null].map((level) => conditionToward(level, 40))).toEqual([
        'CROSS_UP',
        'CROSS_DOWN',
        'CROSS',
        'CROSS',
    ]);
    expect(conditionToward(41, null)).toBe('CROSS');
    expect([60, 61, 20, 19, 47050].map((level) => isFar(level, 40))).toEqual([
        false,
        true,
        false,
        true,
        true,
    ]);
    expect(isFar(null, 40) || isFar(40, null)).toBe(false);
});

describe('the level of a line at the next session', () => {
    const at = (day: string): Bar => ({
        time: Date.parse(`${day}T00:00:00+07:00`),
        open: 1,
        high: 1,
        low: 1,
        close: 1,
        volume: 1,
        isClosed: true,
    });
    // Thứ Tư tới thứ Sáu.
    const bars = ['2026-12-09', '2026-12-10', '2026-12-11'].map(at);
    const line = (from: number, to: number): LineGeometry => ({
        anchors: [
            { time: bars[0]!.time, price: from },
            { time: bars[1]!.time, price: to },
        ],
        flat: false,
        log: false,
    });

    it('moves one bar, over a weekend too', () => {
        expect(nextLevel(line(10, 11), bars)).toBeCloseTo(13, 9);
        expect(nextLevel({ anchors: [{ time: 0, price: 7 }], flat: true, log: false }, bars)).toBe(
            7,
        );
        expect(nextLevel(line(10, 11), [])).toBeNull();
    });

    it('a line that starts later has no level yet', () => {
        const [a, b] = ['2026-12-21', '2026-12-22'].map((day) => at(day).time);
        const later = {
            anchors: [
                { time: a!, price: 1 },
                { time: b!, price: 2 },
            ],
        };
        expect(nextLevel({ ...later, flat: false, log: false }, bars)).toBeNull();
    });
});

describe('the form that is kept', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
    });
    afterEach(() => store.clear());
    const kept = (owner: number | null) => ({ owner, draft: DRAWING, form: FORM, basis: BASIS });

    it('belongs to its owner, and a guest’s to whoever signs in', () => {
        keepForm(kept(null));
        expect(keptForm(7)).toEqual(kept(null));
        keepForm(kept(7));
        expect(keptForm(7)).toEqual(kept(7));
        expect(keptForm(8)).toBeNull();
        expect(store.size).toBe(0);
        keepForm(kept(7));
        expect(keptForm(null)).toBeNull();
        store.set('merix.alertForm', '{broken');
        expect(keptForm(7)).toBeNull();
    });

    it('is only dropped by the form that wrote it', () => {
        const mine = keepForm(kept(7));
        const other = keepForm({ ...kept(7), draft: PRICE });
        dropForm(mine);
        expect(keptForm(7)?.draft).toEqual(PRICE);
        dropForm(other);
        expect(keptForm(7)).toBeNull();
    });
});
