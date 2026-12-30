// @vitest-environment happy-dom
// Bảng kiểm thử với `createTester` giả: mỗi lần chạy chờ tới khi test trả lời. `planSweep` là thật.
import { createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library';
import type { Axis, Cell, Report, Trade } from '@merix/analysis';
import type {
    SweepResult,
    TesterFailure,
    TesterInput,
    TesterReason,
    TestResult,
} from '../../formula/tester';
import type { UserDefId, UserInfo, Workbench } from '../../formula/protocol';
import { loadDrafts, newDraft, saveDraft } from '../../indicators/drafts';
import { fakeUserHost, failed, ready } from '../../indicators/fakeUserHost';
import { setUserHost } from '../../indicators/user';
import { noteTyped } from '../../editor/handover';
import { testerT } from '../../i18n/tester';
import type { ToolTarget } from './types';
import { TesterPanel, type TesterPanelProps } from './TesterPanel';

const t = testerT('vi');

interface TestCall {
    input: TesterInput;
    answer(result: TestResult | TesterFailure): void;
}
interface SweepCall {
    input: TesterInput;
    axes: readonly Axis[];
    progress(done: number, total: number): void;
    signal: AbortSignal;
    answer(result: SweepResult | TesterFailure): void;
}
const calls = vi.hoisted(() => ({ tests: [] as unknown[], sweeps: [] as unknown[] }));
/** Mỗi ca là một người khác: bảng quên những gì ca trước để lại. */
const account = vi.hoisted(() => ({ id: 0 }));
vi.mock('../../../account/boot', () => ({ signedInUserId: () => account.id }));
const tests = calls.tests as TestCall[];
const sweeps = calls.sweeps as SweepCall[];
vi.mock('../../formula/tester', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    createTester: () => ({
        test: (input: TesterInput) => new Promise((answer) => void tests.push({ input, answer })),
        sweep: (
            input: TesterInput,
            axes: readonly Axis[],
            progress: (done: number, total: number) => void,
            signal: AbortSignal,
        ) => new Promise((answer) => void sweeps.push({ input, axes, progress, signal, answer })),
    }),
}));

const ID = 'custom:abcd' as UserDefId;
const span = { start: 0, end: 0 } as never;
const whole = (name: string, defaultValue: number, min: number, max: number) => ({
    name,
    type: { kind: 'int' } as never,
    defaultValue,
    min,
    max,
    span,
});
const CROSS = ready({
    name: 'Cắt nhau',
    inputs: [whole('fast', 5, 1, 60), whole('slow', 20, 1, 200)],
    signals: ['BUY', 'SELL'],
});
const DEFAULTS = {
    capital: 100_000_000,
    size: 1,
    fee: 0.0015,
    tax: 0.001,
    slippage: 0.001,
};

const report = (patch: Partial<Report> = {}): Report => ({
    trades: 24,
    openProfit: null,
    totalReturn: 0.1234,
    holdReturn: 0.5,
    winRate: 0.4,
    profitFactor: 1.5,
    maxDrawdown: 0.2,
    cagr: 0.03,
    sharpe: 0.6,
    missed: { locked: 0, noTrading: 0, tooSmall: 0 },
    filledOpens: 0,
    ...patch,
});
const trade = (patch: Partial<Trade> = {}): Trade => ({
    entryTime: Date.UTC(2026, 0, 5),
    entryPrice: 100,
    exitTime: Date.UTC(2026, 0, 12),
    exitPrice: 110,
    quantity: 900,
    profit: 8_700,
    open: false,
    ...patch,
});
const tested = (patch: Partial<TestResult> = {}): TestResult => ({
    ok: true,
    report: report(),
    trades: [trade()],
    from: '2021-12-29',
    to: '2026-12-29',
    unit: 'VND',
    ...patch,
});
const cell = (params: Record<string, number>, train: number, patch: Partial<Cell> = {}): Cell => ({
    params,
    train: report({ totalReturn: train }),
    check: report({ totalReturn: -0.05, trades: 12 }),
    failure: null,
    ...patch,
});
const swept = (cells: readonly Cell[], patch: Partial<SweepResult> = {}): SweepResult => ({
    ok: true,
    cells,
    split: '2025-06-27',
    from: '2021-12-29',
    to: '2026-12-29',
    unit: 'VND',
    total: cells.length,
    skipped: 0,
    ended: null,
    ...patch,
});
const refused = (reason: TesterReason, patch: Partial<TesterFailure> = {}): TesterFailure => ({
    ok: false,
    reason,
    diagnostics: [],
    ...patch,
});

function mount(info: UserInfo = CROSS, patch: Partial<TesterPanelProps> = {}) {
    const fake = fakeUserHost({ [ID]: info });
    const host: Workbench = {
        ...fake.host,
        check: async () => failed('unsupported'),
        setPreview: async () => failed('unsupported'),
        debugStart: async () => failed('unsupported'),
        debugStep: async () => failed('unsupported'),
        debugStop: () => {},
        serverTarget: async () => failed('unsupported'),
        testRun: async () => failed('unsupported'),
    };
    const target: ToolTarget = { defId: ID, params: { fast: 5, slow: 20 }, name: 'Cắt nhau' };
    const [props, setProps] = createStore<TesterPanelProps>({
        locale: 'vi',
        target,
        signedIn: false,
        loadHost: async () => host,
        chart: { symbol: 'FPT', timeframe: '1D' },
        choices: () => [],
        ...patch,
    });
    const view = render(() => <TesterPanel {...props} />);
    return { ...view, fake, setProps };
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const change = (name: string, value: string) =>
    fireEvent.change(field(name), { target: { value } });

async function runTest(result: TestResult | TesterFailure = tested()) {
    const run = await screen.findByRole<HTMLButtonElement>('button', { name: t('tester.run') });
    // Host và bộ kiểm thử nạp chậm.
    await waitFor(() => expect(run.disabled).toBe(false));
    fireEvent.click(run);
    tests.at(-1)!.answer(result);
    await waitFor(() => expect(screen.queryByText(t('tester.running'))).toBeNull());
}
/** Hai tham số, mỗi tham số hai giá trị. */
async function openSweep() {
    fireEvent.click(await screen.findByRole('button', { name: t('tester.mode.sweep') }));
    fireEvent.click(await screen.findByRole('button', { name: t('sweep.add') }));
    const values = { [t('sweep.from')]: ['5', '20'], [t('sweep.to')]: ['6', '30'] };
    for (const [label, both] of Object.entries({ ...values, [t('sweep.step')]: ['1', '10'] }))
        screen
            .getAllByLabelText(label)
            .forEach((input, i) => fireEvent.input(input, { target: { value: both[i]! } }));
}
const sweepButton = () =>
    screen
        .getAllByRole<HTMLButtonElement>('button', { name: t('sweep.run') })
        .find((b) => b.classList.contains('btn-primary'))!;
const FOUR = [
    cell({ fast: 6, slow: 20 }, 0.3),
    cell({ fast: 5, slow: 20 }, 0.1),
    cell({ fast: 5, slow: 30 }, -0.2, {
        train: report({ totalReturn: -0.2, trades: 3 }),
    }),
    cell({ fast: 6, slow: 30 }, 0, { train: null, check: null, failure: 'timeout' }),
];
async function runSweep(result: SweepResult | TesterFailure = swept(FOUR)) {
    await openSweep();
    await waitFor(() => expect(sweepButton().disabled).toBe(false));
    fireEvent.click(sweepButton());
    sweeps.at(-1)!.answer(result);
    await waitFor(() => expect(screen.queryByText(t('tester.running'))).toBeNull());
}
const words = () => document.body.textContent!;
/** Gõ từng phím vào thứ đang có trong ô. */
function typeKeys(input: HTMLInputElement, text: string) {
    fireEvent.input(input, { target: { value: '' } });
    for (const key of text) fireEvent.input(input, { target: { value: input.value + key } });
}

beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
        key: (i: number) => [...data.keys()][i] ?? null,
        get length() {
            return data.size;
        },
    });
    account.id += 1;
    tests.length = 0;
    sweeps.length = 0;
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('settings', () => {
    it('runs the chosen chart with the parameters and costs shown', async () => {
        mount();
        await screen.findByText(t('tester.none'));
        expect(tests).toHaveLength(0);
        change('fast', '8');
        fireEvent.change(field(t('tester.years')), { target: { value: '3' } });
        await runTest();
        expect(tests[0]!.input).toEqual({
            defId: ID,
            params: { fast: 8, slow: 20 },
            symbol: 'FPT',
            timeframe: '1D',
            years: 3,
            rules: DEFAULTS,
        });
    });

    it('the sweep uses the costs of the test', async () => {
        mount();
        const summary = await screen.findByRole('button', {
            name: /Phí 0.15%, thuế bán 0.1%, trượt giá 0.1%/,
        });
        fireEvent.click(summary);
        change(t('tester.fee'), '0.3');
        change(t('tester.capital'), '50');
        await runTest();
        await runSweep();
        expect(tests[0]!.input.rules).toEqual({ ...DEFAULTS, fee: 0.003, capital: 50_000_000 });
        expect(sweeps[0]!.input.rules).toEqual(tests[0]!.input.rules);

        // Mở lại bảng thì còn nhớ; dữ liệu hỏng thì về mặc định.
        cleanup();
        mount();
        await screen.findByRole('button', { name: /Phí 0.3%/ });
        cleanup();
        localStorage.setItem('merix.testRules', '{"version":1,"rules":{"fee":null}}');
        mount();
        await screen.findByRole('button', { name: /Phí 0.15%/ });
    });

    it('does not run while a field holds a wrong number', async () => {
        mount();
        await screen.findByText(t('tester.none'));
        change('fast', '999');
        fireEvent.click(button(t('tester.run')));
        expect(tests).toHaveLength(0);
        expect(document.activeElement).toBe(field('fast'));
        expect(words()).toContain(t('tester.fixFirst'));
        // Mũi tên sửa số cũng như gõ.
        fireEvent.keyDown(field('fast'), { key: 'ArrowDown' });
        expect(words()).not.toContain(t('tester.fixFirst'));
    });

    it('a formula without buy explains how to add it', async () => {
        mount(ready({ name: 'Đường', signals: [] }));
        await screen.findByText(t('tester.fail.noBuy'));
        expect(words()).toContain('buy(crossover(');
        expect(button(t('tester.run')).disabled).toBe(true);
    });

    it('hidden formulas ask guests to sign in and allow 36 combinations', async () => {
        const hidden = { ...CROSS, server: true } as UserInfo;
        const { setProps } = mount(hidden);
        await screen.findByText(t('tester.guest'));
        expect(screen.getByRole('link', { name: t('tester.signIn') }).getAttribute('href')).toMatch(
            /^\/account\/sign-in\?next=/,
        );
        expect(button(t('tester.run')).disabled).toBe(true);

        setProps('signedIn', true);
        await openSweep();
        const [firstTo] = screen.getAllByLabelText(t('sweep.to'));
        fireEvent.input(firstTo!, { target: { value: '30' } });
        expect(words()).toContain(t('sweep.tooMany', { total: 52, max: 36 }));
        expect(sweepButton().disabled).toBe(true);
    });

    it('other bar types and a missing chart say so before running', async () => {
        const { setProps } = mount(CROSS, { chart: { symbol: 'FPT', timeframe: '3D' } });
        await screen.findByText(t('tester.fail.timeframe'));
        setProps('chart', null);
        await screen.findByText(t('tester.noChart'));
    });

    it('with nothing to test, one press runs an example that is kept for the reader', async () => {
        const { fake } = mount(CROSS, { target: null });
        setUserHost(fake.host);
        await screen.findByText(t('tester.empty'));
        expect(screen.getByRole('link', { name: t('tester.library') }).getAttribute('href')).toBe(
            '/library?signal=BUY',
        );
        expect(button(t('tester.run')).disabled).toBe(true);
        const press = () => fireEvent.click(button(t('tester.tryExample')));
        await waitFor(() => expect(button(t('tester.tryExample')).disabled).toBe(false));
        press();
        const [draft, ...others] = loadDrafts(localStorage);
        expect(others).toEqual([]);
        const defId = `custom:${draft!.id}` as UserDefId;
        expect(tests).toHaveLength(0);
        fake.change(defId, { ...CROSS, name: draft!.name } as UserInfo);
        await waitFor(() => expect(tests).toHaveLength(1));
        expect(tests[0]!.input).toMatchObject({ defId, symbol: 'FPT', params: { slow: 20 } });
        // Nút vừa bấm đã mất cùng lời mời.
        expect(document.activeElement).toBe(button(t('sweep.stop')));
        tests[0]!.answer(tested());
        await waitFor(() => expect(words()).toContain('+12.34%'));
        expect(words()).not.toContain(t('tester.empty'));
        setUserHost(null);
    });

    it('the example that is already there is used again, and a full list says so', async () => {
        const first = mount(CROSS, { target: null });
        await waitFor(() => expect(button(t('tester.tryExample')).disabled).toBe(false));
        fireEvent.click(button(t('tester.tryExample')));
        first.unmount();
        account.id += 1;
        mount(CROSS, { target: null });
        await waitFor(() => expect(button(t('tester.tryExample')).disabled).toBe(false));
        fireEvent.click(button(t('tester.tryExample')));
        expect(loadDrafts(localStorage)).toHaveLength(1);

        cleanup();
        localStorage.removeItem(`merix.customIndicators.${loadDrafts(localStorage)[0]!.id}`);
        for (let i = 0; i < 100; i += 1)
            saveDraft(newDraft({ name: String(i), source: String(i) }), localStorage);
        account.id += 1;
        mount(CROSS, { target: null });
        await waitFor(() => expect(button(t('tester.tryExample')).disabled).toBe(false));
        fireEvent.click(button(t('tester.tryExample')));
        expect(screen.getByRole('alert').textContent).toBe(t('tester.exampleFailed', { max: 100 }));
    });

    it('a remembered formula the editor no longer holds gives way to the chart', async () => {
        noteTyped('A', false);
        const handed = { defId: 'custom:preview' as UserDefId, params: {}, name: 'A', source: 'A' };
        const first = mount(CROSS, { target: handed });
        await screen.findByLabelText(t('tester.formula'));
        first.unmount();
        noteTyped('A2', false);
        const onChart = { defId: ID, params: { fast: 5, slow: 20 }, name: 'Cắt nhau' };
        mount(CROSS, { target: null, choices: () => [onChart] });
        await runTest();
        expect(tests[0]!.input.defId).toBe(ID);
        expect(words()).not.toContain(t('tester.fail.edited'));
    });

    it('a panel opened again keeps the formula, the inputs, the years and the result', async () => {
        const { unmount } = mount();
        await screen.findByText(t('tester.none'));
        change('fast', '8');
        fireEvent.change(field(t('tester.years')), { target: { value: '3' } });
        await runTest();
        await openSweep();
        unmount();
        // Terminal bỏ `target` khi bảng gỡ; trên điện thoại, đổi mã là phải đóng bảng.
        const again = mount(CROSS, { target: null, chart: { symbol: 'VNM', timeframe: '1D' } });
        await screen.findByText(t('sweep.count', { total: 4 }));
        fireEvent.click(button(t('tester.mode.test')));
        expect(field('fast').value).toBe('8');
        expect(words()).toContain('Cắt nhau trên FPT');
        expect(words()).toContain(t('tester.stale'));
        await runTest();
        expect(tests.at(-1)!.input).toMatchObject({
            symbol: 'VNM',
            years: 3,
            params: { fast: 8, slow: 20 },
        });
        again.unmount();
        // Người khác đăng nhập thì không thấy gì của người trước.
        account.id += 1;
        mount(CROSS, { target: null });
        await screen.findByText(t('tester.empty'));
        expect(words()).not.toContain('Cắt nhau');
    });

    it('a panel that cannot load offers to try again', async () => {
        let tries = 0;
        const good = mount().fake.host;
        cleanup();
        mount(CROSS, {
            loadHost: () =>
                ++tries === 1
                    ? Promise.reject(new Error('offline'))
                    : Promise.resolve(good as Workbench),
        });
        fireEvent.click(await screen.findByRole('button', { name: t('tester.retry') }));
        await screen.findByText(t('tester.none'));
    });

    it('another chosen formula brings its own parameters', async () => {
        const other = { defId: ID, params: { fast: 9, slow: 40 }, name: 'Cắt nhau' };
        mount(CROSS, { choices: () => [other] });
        await screen.findByText(t('tester.none'));
        change('fast', '7');
        const select = field(t('tester.formula')) as unknown as HTMLSelectElement;
        expect(select.options).toHaveLength(2);
        fireEvent.change(select, { target: { value: select.options[1]!.value } });
        expect(field('fast').value).toBe('9');
    });

    it('the choice stays while the first formula changes, and gives way to a new request', async () => {
        const [fast, setFast] = createSignal(5);
        // Như Terminal: một lần bấm là một đối tượng mới, tham số đọc sống.
        const live = (): ToolTarget => ({
            defId: ID,
            name: 'Cắt nhau',
            get params() {
                return { fast: fast(), slow: 20 };
            },
        });
        const [target, setTarget] = createSignal(live());
        const host = fakeUserHost({ [ID]: CROSS }).host as Workbench;
        const other = { defId: ID, params: { fast: 9, slow: 40 }, name: 'Cắt nhau' };
        render(() => (
            <TesterPanel
                locale="vi"
                target={target()}
                signedIn={false}
                loadHost={async () => host}
                chart={{ symbol: 'FPT', timeframe: '1D' }}
                choices={() => [other]}
            />
        ));
        await screen.findByText(t('tester.none'));
        const select = field(t('tester.formula')) as unknown as HTMLSelectElement;
        fireEvent.change(select, { target: { value: select.options[1]!.value } });
        change('fast', '12');
        setFast(6);
        expect(field('fast').value).toBe('12');
        setTarget(live());
        expect(field('fast').value).toBe('6');
    });
});

describe('the report', () => {
    it('a result from an earlier day is old: the prices may have changed since', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T08:00:00Z') });
        try {
            const { unmount } = mount();
            await runTest();
            expect(words()).not.toContain(t('tester.stale'));
            unmount();
            vi.setSystemTime(new Date('2026-12-29T08:00:00Z'));
            mount();
            // Chưa nạp xong thì kết quả nào cũng mờ.
            await waitFor(() => expect(button(t('tester.run')).disabled).toBe(false));
            expect(words()).toContain(t('tester.stale'));
        } finally {
            vi.useRealTimers();
        }
    });

    it('both warnings are visible without scrolling the report', async () => {
        const { container } = mount();
        await runTest();
        for (const key of ['tester.past', 'tester.notModelled'] as const)
            expect(screen.getByText(t(key)).closest('.tester-report')).toBeNull();
        expect(container.querySelector('.tester-report')!.textContent).toContain('+12.34%');
    });

    it('shows dates, buy and hold, signs, and a dash for what has no number', async () => {
        mount();
        await runTest(
            tested({ report: report({ profitFactor: null, sharpe: -0.4, holdReturn: -0.1 }) }),
        );
        const value = (key: Parameters<typeof t>[0]) =>
            screen.getByText(t(key), { selector: 'dt' }).nextElementSibling!.textContent;
        expect(words()).toContain('Từ 29/12/2021 đến 29/12/2026');
        expect(value('tester.hold')).toBe('−10.00%');
        expect(value('tester.drawdown')).toBe('−20.00%');
        expect(value('tester.winRate')).toBe('40.0%');
        expect(value('tester.profitFactor')).toBe('–');
        expect(value('tester.sharpe')).toBe('−0.40');
        const table = screen.getByRole('table', { name: t('tester.tradeList') });
        expect(
            within(table)
                .getAllByRole('cell')
                .map((c) => c.textContent),
        ).toEqual(['05/01/2026', '100.00', '12/01/2026', '110.00', '900', '+9.67%', '+8,700,000']);
    });

    it('says what the figures and prices are, in plain words', async () => {
        const { setProps } = mount();
        await runTest();
        for (const key of ['tester.about.drawdown', 'tester.about.sharpe'] as const)
            expect(words()).toContain(t(key));
        expect(words()).toContain(t('tester.fills'));
        expect(words()).toContain(t('tester.priceNote'));
        setProps('chart', { symbol: 'VNINDEX', timeframe: '1D' });
        await runTest(tested({ unit: 'POINT' }));
        // Điểm của chỉ số không phải nghìn đồng.
        expect(words()).not.toContain(t('tester.priceNote'));
        expect(words()).toContain(t('tester.pointNote'));
    });

    it('years before 2016 say that today’s rules are used for them', async () => {
        mount();
        await runTest(tested({ from: '2016-01-04' }));
        expect(words()).not.toContain(t('tester.oldRules'));
        await runTest(tested({ from: '2015-12-31' }));
        expect(words()).toContain(t('tester.oldRules'));
    });

    it('few trades are marked in words', async () => {
        mount();
        await runTest(tested({ report: report({ trades: 4 }) }));
        expect(words()).toContain(t('tester.fewTradesNote', { count: 10 }));
        await runSweep();
        expect(screen.getAllByText(t('tester.fewTrades'))).toHaveLength(1);
    });

    it('one open trade and nothing closed is still too few', async () => {
        const { setProps } = mount();
        const held = {
            report: report({ trades: 0, openProfit: 90_000, totalReturn: 0.9, winRate: null }),
            trades: [trade({ open: true })],
        };
        await runTest(tested(held));
        expect(words()).toContain(t('tester.fewTradesNote', { count: 10 }));
        setProps('chart', { symbol: 'VNINDEX', timeframe: '1D' });
        await runTest(tested({ ...held, unit: 'POINT' }));
        expect(words()).toContain(t('tester.fewTradesNote', { count: 10 }));
        expect(words()).toContain(t('tester.openTradeOnly', { date: '29/12/2026' }));
        expect(words()).not.toContain('90,000,000');
    });

    it('an old result says which inputs and costs it had', async () => {
        mount();
        await runTest();
        fireEvent.click(button('Phí 0.15%, thuế bán 0.1%, trượt giá 0.1%'));
        typeKeys(field(t('tester.fee')), '0,3');
        fireEvent.change(field(t('tester.fee')));
        change('fast', '9');
        const old = document.querySelector('.tester-outcome')!.textContent;
        expect(old).toContain('fast 5, slow 20');
        expect(old).toContain('Phí 0.15%, thuế bán 0.1%, trượt giá 0.1%');
        expect(old).toContain(t('tester.capitalUsed', { capital: 100, size: 100 }));
        await runTest();
        expect(tests[1]!.input.rules.fee).toBe(0.003);
        await runSweep();
        // Lượt dò không nói giá trị gốc của tham số đang dò.
        expect(document.querySelector('.tester-outcome')!.textContent).not.toContain('fast 9');
    });

    it('unfilled orders and missing opening prices are counted', async () => {
        mount();
        await runTest(
            tested({
                report: report({
                    missed: { locked: 2, noTrading: 0, tooSmall: 1 },
                    filledOpens: 3,
                    openProfit: 1_500,
                }),
            }),
        );
        expect(words()).toContain(
            'Lệnh không khớp: 2 lần vì cả phiên chỉ có một mức giá, tăng khi muốn mua hoặc giảm khi muốn bán, 1 lần vì không đủ tiền mua 100 cổ phiếu.',
        );
        expect(words()).toContain(t('tester.filledOpens', { count: 3 }));
        expect(words()).toContain(
            t('tester.openTrade', { profit: '+1,500,000', date: '29/12/2026' }),
        );
        expect(words()).toContain('+1,500,000 đồng');
    });

    it('an index says it cannot be traded', async () => {
        mount(CROSS, { chart: { symbol: 'VNINDEX', timeframe: '1D' } });
        await runTest(tested({ unit: 'POINT', report: report({ openProfit: 5 }) }));
        expect(words()).toContain(t('tester.notTradable'));
        // Không có số cổ phiếu hay số tiền nào.
        expect(screen.queryByText(t('tester.quantity'))).toBeNull();
        expect(screen.queryByText(t('tester.tradeMoney'))).toBeNull();
    });

    it('changed settings mark the old result as stale', async () => {
        const { setProps, fake } = mount();
        await runTest();
        expect(screen.queryByText(t('tester.stale'))).toBeNull();
        change('fast', '9');
        expect(words()).toContain(t('tester.stale'));
        change('fast', '5');
        expect(screen.queryByText(t('tester.stale'))).toBeNull();
        setProps('chart', { symbol: 'VNM', timeframe: '1D' });
        expect(words()).toContain(t('tester.stale'));
        // Kết quả vẫn mang tên mã đã chạy, và không tự chạy lại.
        expect(words()).toContain('Cắt nhau trên FPT, khung ngày');
        expect(tests).toHaveLength(1);
        fireEvent.click(button(t('tester.again')));
        expect(tests[1]!.input.symbol).toBe('VNM');
        tests[1]!.answer(tested());
        await waitFor(() => expect(screen.queryByText(t('tester.running'))).toBeNull());
        expect(screen.queryByText(t('tester.stale'))).toBeNull();
        fake.change(ID, { ...CROSS, rev: 2 } as UserInfo);
        expect(words()).toContain(t('tester.stale'));
    });

    it('each failure has its own words', async () => {
        mount();
        await runTest(refused('notCausal'));
        expect(words()).toContain(t('tester.fail.notCausal'));
        await runTest(refused('limited', { retryAfter: 40 }));
        expect(words()).toContain(t('tester.fail.limited'));
        expect(words()).toContain(t('tester.retryAfter', { seconds: 40 }));
        await runTest(refused('changed'));
        expect(words()).toContain(t('tester.fail.changed'));
        await runTest(refused('signIn'));
        expect(screen.getByRole('link', { name: t('tester.signIn') })).toBeTruthy();
    });
});

describe('the sweep', () => {
    it('too many combinations says how many', async () => {
        mount();
        await openSweep();
        expect(words()).toContain(t('sweep.count', { total: 4 }));
        const [, slowTo] = screen.getAllByLabelText(t('sweep.to'));
        fireEvent.input(slowTo!, { target: { value: '200' } });
        const [, slowStep] = screen.getAllByLabelText(t('sweep.step'));
        fireEvent.input(slowStep!, { target: { value: '0.5' } });
        expect(words()).toContain(t('tester.fail.wholeSteps', { name: 'slow' }));
        fireEvent.input(slowStep!, { target: { value: '1' } });
        const [fastTo] = screen.getAllByLabelText(t('sweep.to'));
        fireEvent.input(fastTo!, { target: { value: '14' } });
        expect(words()).toContain(t('sweep.tooMany', { total: '1,810', max: 500 }));
        expect(sweepButton().disabled).toBe(true);
        fireEvent.input(fastTo!, { target: { value: '' } });
        expect(words()).toContain(t('tester.fail.stepInvalid'));
    });

    it('decimals and negatives can be typed key by key', async () => {
        const real = { ...whole('fast', 2, 0, 0), type: { kind: 'number' }, min: undefined };
        mount(ready({ inputs: [{ ...real, max: undefined } as never], signals: ['BUY'] }));
        fireEvent.click(await screen.findByRole('button', { name: t('tester.mode.sweep') }));
        await waitFor(() => expect(sweepButton().disabled).toBe(false));
        for (const [from, to, step, read] of [
            ['0,5', '1.5', '0,25', [0.5, 1.5, 0.25]],
            ['-5', '-1,5', '0.5', [-5, -1.5, 0.5]],
        ] as const) {
            typeKeys(field(t('sweep.from')), from);
            typeKeys(field(t('sweep.to')), to);
            typeKeys(field(t('sweep.step')), step);
            expect(field(t('sweep.from')).value).toBe(from);
            fireEvent.click(sweepButton());
            const { axes, answer } = sweeps.at(-1)!;
            expect([axes[0]!.from, axes[0]!.to, axes[0]!.step]).toEqual(read);
            answer(swept([cell({ fast: 1 }, 0.1)]));
            await waitFor(() => expect(sweepButton().textContent).toBe(t('sweep.run')));
        }
        // Viết cách khác mà cùng số thì kết quả không cũ; rời ô thì thấy số đã hiểu.
        typeKeys(field(t('sweep.step')), '0,50');
        expect(screen.queryByText(t('tester.stale'))).toBeNull();
        fireEvent.change(field(t('sweep.step')));
        expect(field(t('sweep.step')).value).toBe('0.5');
        fireEvent.keyDown(field(t('sweep.from')), { key: 'ArrowUp' });
        expect(field(t('sweep.from')).value).toBe('-4');
        typeKeys(field(t('sweep.from')), '-');
        expect(words()).toContain(t('tester.fail.stepInvalid'));
    });

    it('on a narrow screen each number says which part it belongs to', async () => {
        mount();
        await runSweep();
        const row = button('fast 6, slow 20').closest('tr')!;
        expect(
            [...row.querySelectorAll('td')].map((c) => [c.dataset.label, c.textContent]),
        ).toEqual([
            ['Dò (70% đầu): Lãi sau phí', '+30.00%'],
            ['Giảm sâu nhất', '−20.00%'],
            ['Số lệnh', '24'],
            ['Kiểm lại (30% cuối): Lãi sau phí', '−5.00%'],
            ['Giảm sâu nhất', '−20.00%'],
            ['Số lệnh', '12'],
        ]);
    });

    it('a row of another formula cannot be used', async () => {
        const other = 'custom:other' as UserDefId;
        const { fake } = mount(CROSS, {
            choices: () => [{ defId: other, params: {}, name: 'RSI' }],
        });
        fake.change(
            other,
            ready({ name: 'RSI', inputs: [whole('fast', 14, 2, 60)], signals: ['BUY'] }),
        );
        await runSweep();
        expect(button('fast 6, slow 20').disabled).toBe(false);
        const select = field(t('tester.formula')) as unknown as HTMLSelectElement;
        fireEvent.change(select, { target: { value: select.options[1]!.value } });
        const row = button('fast 6, slow 20');
        expect(row.disabled).toBe(true);
        fireEvent.click(row.closest('tr')!);
        fireEvent.click(button(t('tester.mode.test')));
        expect(field('fast').value).toBe('14');
        expect(words()).not.toContain(t('sweep.used', { params: 'fast 6, slow 20' }));
    });

    it('progress has a name and the end is announced', async () => {
        mount();
        await openSweep();
        await waitFor(() => expect(sweepButton().disabled).toBe(false));
        const said = () => screen.getAllByRole('status').map((each) => each.textContent);
        expect(said()).toContain(t('sweep.count', { total: 4 }));
        fireEvent.click(sweepButton());
        sweeps[0]!.progress(1, 4);
        expect(screen.getByRole('progressbar', { name: t('tester.running') })).toBeTruthy();
        sweeps[0]!.answer(swept(FOUR));
        await waitFor(() => expect(said()).toContain(t('tester.finished')));
        fireEvent.click(sweepButton());
        sweeps[1]!.answer(swept(FOUR, { ended: 'broken' }));
        await waitFor(() => expect(said()).toContain(t('tester.endedEarly')));
        fireEvent.click(sweepButton());
        sweeps[2]!.answer(refused('offline'));
        await waitFor(() => expect(said()).toContain(t('tester.noResult')));
    });

    it('sends the axes and shows the two parts with their dates', async () => {
        mount();
        await runSweep();
        expect(sweeps[0]!.axes).toEqual([
            { name: 'fast', from: 5, to: 6, step: 1 },
            { name: 'slow', from: 20, to: 30, step: 10 },
        ]);
        expect(words()).toContain(
            'Dò từ 29/12/2021 đến trước 27/06/2025, kiểm lại từ 27/06/2025 đến 29/12/2026',
        );
        for (const key of ['sweep.best', 'sweep.repeat', 'tester.past'] as const)
            expect(screen.getByText(t(key)).closest('.tester-report')).toBeNull();
        expect(words()).toContain(t('tester.fail.timeout'));
    });

    it('the check columns cannot be sorted', async () => {
        mount();
        await runSweep();
        const table = screen.getByRole('table', { name: t('sweep.table') });
        for (const head of within(table).getAllByRole('columnheader'))
            expect(within(head).queryByRole('button')).toBeNull();
        expect(table.querySelectorAll('[aria-sort]')).toHaveLength(1);
        const first = within(table).getAllByRole('row')[2]!;
        expect(first.textContent).toContain('fast 6, slow 20');
        expect(first.textContent).toContain('+30.00%');
    });

    it('a chosen row sets the parameters of the test and runs nothing', async () => {
        mount();
        await runSweep();
        fireEvent.click(button('fast 6, slow 20'));
        expect(field('fast').value).toBe('6');
        expect(words()).toContain(t('sweep.used', { params: 'fast 6, slow 20' }));
        expect(tests).toHaveLength(0);
        fireEvent.input(field('fast'), { target: { value: '7' } });
        expect(words()).not.toContain(t('sweep.used', { params: 'fast 6, slow 20' }));
        // Kết quả dò không cũ đi vì chính giá trị đang được dò.
        fireEvent.click(button(t('tester.mode.sweep')));
        expect(screen.queryByText(t('tester.stale'))).toBeNull();
        // Mũi tên cũng là sửa.
        fireEvent.click(button('fast 6, slow 20'));
        expect(words()).toContain(t('sweep.used', { params: 'fast 6, slow 20' }));
        fireEvent.keyDown(field('fast'), { key: 'ArrowUp' });
        expect(field('fast').value).toBe('7');
        expect(words()).not.toContain(t('sweep.used', { params: 'fast 6, slow 20' }));
    });

    it('a set picked from the sweep says so for as long as it is used', async () => {
        const { setProps, fake } = mount();
        await runSweep();
        const here = t('sweep.chosenHere', { params: 'fast 6, slow 20' });
        const check =
            'Ở phần kiểm lại của lượt dò trên FPT, từ 27/06/2025, lãi sau phí của bộ này là −5.00% (số lệnh: 12).';
        expect(words()).not.toContain(here);
        fireEvent.click(button('fast 6, slow 20'));
        const note = () => screen.queryByText(`${here} ${check}`);
        expect(note()!.closest('.tester-report')).toBeNull();
        await runTest();
        await runTest();
        expect(note()).not.toBeNull();
        // Đổi tham số: kết quả đang hiện vẫn là của bộ ấy, tới khi chạy lại.
        change('fast', '7');
        expect(note()).not.toBeNull();
        await runTest();
        expect(note()).toBeNull();
        change('fast', '6');
        expect(note()).not.toBeNull();
        // Mã khác: bộ này không được chọn trên giá của nó.
        setProps('chart', { symbol: 'VNM', timeframe: '1D' });
        await runTest();
        expect(note()).toBeNull();
        expect(words()).toContain(
            `${t('sweep.chosenElsewhere', { params: 'fast 6, slow 20', symbol: 'FPT' })} ${check}`,
        );
        fireEvent.click(button(t('tester.mode.sweep')));
        expect(words()).not.toContain(check);
        fireEvent.click(button(t('tester.mode.test')));
        // Công thức đã sửa: con số kia là của bản cũ. Kết quả đang hiện cũng của bản cũ thì còn đúng.
        setProps('chart', { symbol: 'FPT', timeframe: '1D' });
        fake.change(ID, { ...CROSS, rev: 2 } as UserInfo);
        expect(words()).toContain(check);
        await runTest();
        expect(words()).toContain(here);
        expect(words()).not.toContain(check);
    });

    it('stopping keeps the finished rows', async () => {
        mount();
        await openSweep();
        fireEvent.click(sweepButton());
        sweeps[0]!.progress(2, 4);
        expect(words()).toContain(t('sweep.progress', { done: 2, total: 4 }));
        fireEvent.click(button(t('sweep.stop')));
        expect(sweeps[0]!.signal.aborted).toBe(true);
        sweeps[0]!.answer(swept(FOUR.slice(0, 2), { total: 4, ended: 'stopped' }));
        await screen.findByText(t('sweep.stopped', { done: 2, total: 4 }));
        expect(button('fast 5, slow 20')).toBeTruthy();
    });

    it('stopping before any row is not an error', async () => {
        mount();
        await openSweep();
        fireEvent.click(sweepButton());
        fireEvent.click(button(t('sweep.stop')));
        sweeps[0]!.answer(refused('superseded'));
        await waitFor(() => expect(sweepButton()).toBeTruthy());
        expect(words()).not.toContain(t('tester.fail.superseded'));
    });

    it('the heat map reads without colour', async () => {
        mount();
        await runSweep();
        fireEvent.click(button(t('sweep.viewMap')));
        const map = screen.getByRole('table', {
            name: t('sweep.map', { row: 'fast', column: 'slow' }),
        });
        const rows = within(map)
            .getAllByRole('row')
            .map((row) => [...row.children].map((c) => c.textContent));
        expect(rows).toEqual([
            ['fast \\ slow', '20', '30'],
            ['5', '+10.0%', '−20.0%*'],
            ['6', '+30.0%', '×'],
        ]);
        expect(words()).toContain(t('sweep.mapNote', { count: 10 }));
    });

    it('closing the panel aborts the sweep and ignores the late answer', async () => {
        const { fake, unmount } = mount();
        await openSweep();
        fireEvent.click(sweepButton());
        unmount();
        expect(sweeps[0]!.signal.aborted).toBe(true);
        expect(fake.listeners.size).toBe(0);
        sweeps[0]!.answer(swept(FOUR));
        await Promise.resolve();
        expect(document.body.textContent).toBe('');
    });
});
