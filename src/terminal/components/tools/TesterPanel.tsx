/**
 * Bảng kiểm thử và dò tham số. Không bao giờ tự chạy: đổi cài đặt thì kết quả cũ mờ đi và có nút
 * chạy lại. Mỗi việc giữ kết quả riêng, chuyển qua lại không mất. Đóng rồi mở lại cũng còn (`kept.ts`):
 * trên điện thoại, muốn đổi mã là phải đóng bảng.
 */
import {
    batch,
    createEffect,
    createMemo,
    createSignal,
    For,
    on,
    onCleanup,
    Show,
    untrack,
    type JSX,
} from 'solid-js';
import { LIMITS, type Cell, type Report } from '@merix/analysis';
import { controlBounds, type ParameterValue } from '@merix/formula';
import { isDailyTimeframe, type DailyTimeframe } from '@merix/market';
import { localePath, type Locale } from '@core/i18n';
import { createToolsClient } from '../../../tools/client';
import { dayOf } from '../../data/merixBars';
import { handedProblem } from '../../editor/handover';
import type { Params, Workbench } from '../../formula/protocol';
import type { SweepResult, TesterFailure, TesterInput, TestResult } from '../../formula/tester';
import { terminalT, type TerminalT } from '../../i18n';
import { writeDate } from '../../i18n/dates';
import { formatNumber } from '../../i18n/numbers';
import { failureKey, testerT, type TesterT } from '../../i18n/tester';
import { MAX_DRAFTS } from '../../indicators/drafts';
import { isUserDefId } from '../../indicators/user';
import { browserStorage } from '../../workspace/watchlists';
import { InputControl } from '../indicators/InputControl';
import { openExample } from './example';
import { createKept } from './kept';
import { onePress } from './press';
import { loadRules, RulesForm, rulesText, saveRules } from './RulesForm';
import {
    axisOf,
    paramsText,
    suggest,
    SweepAxes,
    SweepTable,
    type AxisDraft,
    type Labels,
} from './SweepTable';
import { percent, TestReport } from './TestReport';
import type { ToolTarget } from './types';
import '../../styles/tester.css';

export interface TesterPanelProps {
    locale: Locale;
    target: ToolTarget | null;
    signedIn: boolean;
    loadHost(): Promise<Workbench>;
    /** Mã và khung của ô đang chọn. */
    chart: { symbol: string; timeframe: string } | null;
    /** Chỉ báo có `buy()` ở ô đang chọn. */
    choices(): readonly ToolTarget[];
}

type Mode = 'test' | 'sweep';
const MODES: readonly Mode[] = ['test', 'sweep'];
const YEARS = { '1': 1, '3': 3, '5': 5, '10': 10, all: null } as const;
type Years = keyof typeof YEARS;

/** Cài đặt của một lần chạy; `rev` đổi khi công thức bị sửa. */
interface Settings {
    readonly name: string;
    /** Nhãn của các tham số có `title`. */
    readonly labels: Labels;
    readonly rev: number;
    readonly input: TesterInput;
}
interface Done<Result> {
    readonly key: string;
    readonly settings: Settings;
    /** Các tham số giữ một giá trị trong lần chạy. */
    readonly fixed: Params;
    readonly result: Result | TesterFailure;
}
interface Problem {
    readonly text: string;
    /** Hai dòng `buy` và `sell` mẫu, cho người viết công thức. */
    readonly example?: boolean;
    /** Mời chạy chiến lược mẫu hay chọn trong thư viện. */
    readonly start?: boolean;
    readonly signIn?: boolean;
}
/** Bộ tham số lấy từ một dòng của lượt dò, và nó ra sao ở phần kiểm lại. */
interface Chosen {
    readonly defId: string;
    /** Công thức lúc dò: sửa rồi thì con số ở phần kiểm lại không còn là của nó. */
    readonly rev: number;
    readonly symbol: string;
    readonly params: Cell['params'];
    readonly labels: Labels;
    readonly split: string;
    readonly check: Report | null;
}

const EXAMPLE = `buy(crossover(ema(close, 10), ema(close, 30)))
sell(crossunder(ema(close, 10), ema(close, 30)))`;

const keyOf = ({ defId, params }: ToolTarget) => JSON.stringify([defId, params]);

export function TesterPanel(props: TesterPanelProps): JSX.Element {
    const t: TesterT = (key, params) => testerT(props.locale)(key, params);
    const tt: TerminalT = (key, params) => terminalT(props.locale)(key, params);
    /** Khung khác (3D) không kiểm thử được, có câu riêng nói thế: giữ nguyên mã của nó. */
    const frameName = (timeframe: string) =>
        isDailyTimeframe(timeframe) ? t(`tester.timeframe.${timeframe}`) : timeframe;
    let root!: HTMLElement;
    let runButton!: HTMLButtonElement;

    /* ------------------------------------------------ nạp host và bộ kiểm thử */

    const [loaded, setLoaded] = createSignal<Awaited<ReturnType<typeof load>> | null>(null);
    const [loadFailed, setLoadFailed] = createSignal(false);
    const [changes, countChange] = createSignal(0);
    let closed = false;
    let unsubscribe = () => {};
    async function load() {
        const [host, { createTester, planSweep }] = await Promise.all([
            props.loadHost(),
            import('../../formula/tester'),
        ]);
        return { host, planSweep, tester: createTester({ host, tools: createToolsClient() }) };
    }
    async function open() {
        setLoadFailed(false);
        try {
            const parts = await load();
            if (closed) return;
            unsubscribe = parts.host.onChange(() => countChange((n) => n + 1));
            setLoaded(parts);
        } catch {
            if (!closed) setLoadFailed(true);
        }
    }
    void open();

    /* ------------------------------------------------------------- cài đặt */

    const [mode, setMode] = createKept<Mode>('tester.mode', 'test');
    // Terminal bỏ `target` khi bảng gỡ, nên bảng tự nhớ nó cho lần mở sau.
    const [given, setGiven] = createKept<ToolTarget | null>('tester.given', null);
    const [example, setExample] = createKept<ToolTarget | null>('tester.example', null);
    const [picked, setPicked] = createKept<{ key: string; defId: string } | null>(
        'tester.picked',
        null,
    );
    const take = (target: ToolTarget | null) => {
        if (target)
            batch(() => {
                setGiven(target);
                setPicked(null);
            });
    };
    take(props.target);
    // Trình soạn đã sang công thức khác từ lần mở trước: nhường cho chiến lược trên biểu đồ.
    if (!props.target && handedProblem(given()?.source)) setGiven(null);
    const [years, setYears] = createKept<Years>('tester.years', '5');
    const [rules, setRules] = createSignal(loadRules());
    /** Tham số đã sửa, của đúng lựa chọn mang khoá ấy. */
    const [edits, setEdits] = createKept<{ key: string | undefined; params: Params }>(
        'tester.edits',
        { key: undefined, params: {} },
    );
    /** Lời báo gần nhất ở dòng trạng thái: chạy xong, hay vừa lấy tham số từ một dòng của lượt dò. */
    const [news, setNews] = createSignal<string | null>(null);
    /** `key`: công thức mà các trục này thuộc về. */
    const [sweepOf, setSweepOf] = createKept<{ key: string; axes: readonly AxisDraft[] }>(
        'tester.axes',
        { key: '', axes: [] },
    );
    const axes = () => sweepOf().axes;
    const setAxes = (next: readonly AxisDraft[]) => setSweepOf({ ...sweepOf(), axes: next });
    const [chosen, setChosen] = createKept<Chosen | null>('tester.chosen', null);

    const options = createMemo(() => {
        const byKey = new Map<string, ToolTarget>();
        for (const target of [given(), ...props.choices(), example()])
            if (target && !byKey.has(keyOf(target))) byKey.set(keyOf(target), target);
        return [...byKey].map(([key, target]) => ({ key, target }));
    });
    const selected = createMemo(() => {
        const want = picked();
        const all = options();
        return (
            all.find(({ key }) => key === want?.key) ??
            // Tham số trên biểu đồ vừa đổi: vẫn là chỉ báo đang chọn.
            all.find(({ target }) => target.defId === want?.defId) ??
            all[0]
        );
    });
    const selectedKey = createMemo(() => selected()?.key);
    const overrides = () => (edits().key === selectedKey() ? edits().params : {});
    const setOverrides = (params: Params) => setEdits({ key: selectedKey(), params });
    createEffect(
        on(
            // Theo đối tượng: mỗi lần mở bảng cho một công thức là một đối tượng mới, còn tham số của
            // nó đổi trên biểu đồ thì không được giật lựa chọn của người dùng.
            () => props.target,
            take,
            { defer: true },
        ),
    );
    createEffect(on(selectedKey, () => setNews(null), { defer: true }));

    const info = createMemo(() => {
        changes();
        const defId = selected()?.target.defId;
        return isUserDefId(defId) ? loaded()?.host.info(defId) : undefined;
    });
    const formula = () => {
        const now = info();
        return now?.state === 'ready' ? now : undefined;
    };
    const inputs = () => formula()?.inputs ?? [];
    const labels = createMemo((): Labels =>
        Object.fromEntries(
            inputs().map((input) => [input.name, controlBounds(input).title ?? input.name]),
        ),
    );
    const labelOf = (name = '') => labels()[name] ?? name;
    const numeric = () =>
        inputs().filter(({ type: { kind } }) => kind === 'int' || kind === 'number');
    /** Tham số giữ một giá trị; lúc dò thì trừ các tham số đang dò. */
    const fixed = () =>
        inputs().filter(
            ({ name }) => mode() === 'test' || !axes().some((axis) => axis.name === name),
        );
    /** Đủ mọi tham số công thức khai, trừ tham số mà mặc định của nó là một biểu thức. */
    const params = createMemo((): Params => {
        const given = { ...selected()?.target.params, ...overrides() };
        return Object.fromEntries(
            inputs()
                .map(({ name, defaultValue }) => [name, given[name] ?? defaultValue] as const)
                .filter((pair): pair is [string, ParameterValue] => pair[1] !== null),
        );
    });
    const nameOf = (target: ToolTarget) => target.name || info()?.name || t('tester.formula');
    /** Một chỉ báo nằm hai lần trên biểu đồ thì phân biệt bằng tham số. */
    const optionName = ({ target }: { target: ToolTarget }) =>
        options().filter((other) => other.target.name === target.name).length > 1
            ? `${nameOf(target)} (${Object.values(target.params).join(', ')})`
            : nameOf(target);

    const settings = createMemo((): Settings | null => {
        const [option, chart, now] = [selected(), props.chart, formula()];
        if (!option || !chart || !now || !isUserDefId(option.target.defId)) return null;
        return {
            name: nameOf(option.target),
            labels: labels(),
            rev: now.rev,
            input: {
                defId: option.target.defId,
                params: params(),
                symbol: chart.symbol,
                timeframe: chart.timeframe as DailyTimeframe,
                years: YEARS[years()],
                rules: rules(),
            },
        };
    });

    // Công thức khác, hay vừa thêm bớt tham số: gợi ý lại từ đầu.
    createEffect(
        on(
            () =>
                formula() &&
                JSON.stringify([selected()?.target.defId, numeric().map(({ name }) => name)]),
            (key) => {
                if (key === undefined || key === sweepOf().key) return;
                const first = numeric().slice(0, 1);
                setSweepOf({
                    key,
                    axes: first.map((each) => suggest(each, params()[each.name])),
                });
            },
        ),
    );
    const limit = () => (formula()?.server ? LIMITS.serverCells : LIMITS.browserCells);
    const ranges = () => axes().map((axis) => axisOf(axis));
    const plan = createMemo(() => loaded()?.planSweep(inputs(), ranges(), limit()));
    const planText = () => {
        const now = plan();
        const count = (value: number) => formatNumber(value, props.locale);
        if (now === undefined) return '';
        if (now.ok) {
            const total = t('sweep.count', { total: count(now.total) });
            return now.skipped === 0
                ? total
                : `${total}. ${t('sweep.skipped', { count: count(now.skipped) })}`;
        }
        return now.reason === 'tooManyCombinations'
            ? t('sweep.tooMany', { total: count(now.total!), max: limit() })
            : t(failureKey(now.reason), { name: labelOf(now.name) });
    };

    const explain = (reason: string, more: Partial<TesterFailure> = {}): Problem => ({
        text: [
            t(failureKey(reason), { name: labelOf(more.name) }),
            ...(more.retryAfter ? [t('tester.retryAfter', { seconds: more.retryAfter })] : []),
        ].join(' '),
        example: reason === 'noBuy',
        start: ['noBuy', 'missing', 'removed'].includes(reason),
        signIn: reason === 'signIn',
    });
    /** Vì sao chưa chạy được; biết trước khi bấm. */
    const problem = createMemo((): Problem | null => {
        const now = info();
        const option = selected();
        if (!option) return { text: t('tester.empty'), start: true };
        if (!props.chart) return { text: t('tester.noChart') };
        if (!isUserDefId(option.target.defId)) return explain('noBuy');
        const handed = handedProblem(option.target.source);
        if (handed) return explain(handed);
        if (now === undefined || now.state === 'loading') return { text: t('tester.loading') };
        if (now.state === 'failed') return explain(now.reason);
        if (!now.signals.includes('BUY')) return explain('noBuy');
        if (now.server && !props.signedIn) return { text: t('tester.guest'), signIn: true };
        return isDailyTimeframe(props.chart.timeframe) ? null : explain('timeframe');
    });

    /* ---------------------------------------------------------------- chạy */

    const [running, setRunning] = createSignal<{ mode: Mode; done: number; total: number } | null>(
        null,
    );
    const [tested, setTested] = createKept<Done<TestResult> | null>('tester.tested', null);
    const [swept, setSwept] = createKept<Done<SweepResult> | null>('tester.swept', null);
    const [fixFirst, setFixFirst] = createSignal(false);
    let turn = 0;
    let stopper = new AbortController();

    /** Lượt dò không phụ thuộc giá trị gốc của tham số đang dò. */
    const fixedOf = (of: Mode, { params }: TesterInput): Params =>
        Object.fromEntries(
            Object.entries(params).filter(
                ([name]) => of === 'test' || !axes().some((axis) => axis.name === name),
            ),
        );
    /** Giống nhau thì chắc chắn cùng kết quả. Có ngày: sang ngày khác là tải lại giá. */
    const runKey = (of: Mode, { input, rev }: Settings) =>
        JSON.stringify([
            dayOf(Date.now()),
            rev,
            { ...input, params: fixedOf(of, input) },
            of === 'sweep' ? ranges() : [],
        ]);
    const last = () => (mode() === 'test' ? tested() : swept());
    const stale = () => {
        const now = settings();
        return now === null || last()?.key !== runKey(mode(), now);
    };
    const canRun = () =>
        settings() !== null && problem() === null && (mode() === 'test' || plan()?.ok === true);

    async function start() {
        const [now, parts, doing] = [settings(), loaded(), mode()];
        if (now === null || parts === null || !canRun()) return;
        const wrong = root.querySelector<HTMLElement>('[aria-invalid="true"]');
        setFixFirst(wrong !== null);
        if (wrong) return wrong.focus();

        const mine = ++turn;
        const key = runKey(doing, now);
        const fixed = fixedOf(doing, now.input);
        stopper = new AbortController();
        setNews(null);
        setRunning({ mode: doing, done: 0, total: 0 });
        const finish = <Result extends { ok: true }>(
            result: Result | TesterFailure,
            keep: (done: Done<Result>) => void,
        ) => {
            if (mine !== turn) return;
            setRunning(null);
            // Dừng trước khi có kết quả nào: không phải lỗi, kết quả cũ còn nguyên.
            if (!result.ok && result.reason === 'superseded') return;
            keep({ key, settings: now, fixed, result });
            const early = 'ended' in result && result.ended !== null;
            setNews(
                t(!result.ok ? 'tester.noResult' : early ? 'tester.endedEarly' : 'tester.finished'),
            );
        };
        const failed = (reason: TesterFailure['reason']): TesterFailure => ({
            ok: false,
            reason,
            diagnostics: [],
        });
        const crashed = () => failed('crashed');
        const { source } = selected()!.target;
        // Chỉ công thức từ trình soạn mới phải hỏi: mã ở đó đổi được dưới chân bảng này.
        const held =
            source === undefined
                ? null
                : await parts.host.serverTarget(now.input.defId).catch(() => null);
        if (mine !== turn) return;
        const refused = handedProblem(source, held) && failed('changed');
        if (doing === 'test')
            finish(refused ?? (await parts.tester.test(now.input).catch(crashed)), setTested);
        else if (refused) finish(refused, setSwept);
        else
            finish(
                await parts.tester
                    .sweep(
                        now.input,
                        ranges(),
                        (done, total) => {
                            if (mine === turn) setRunning({ mode: doing, done, total });
                        },
                        stopper.signal,
                    )
                    .catch(crashed),
                setSwept,
            );
    }
    /* Nút "Chạy thử ví dụ": lưu nháp, chọn nó, rồi chạy ngay khi nó nạp xong. */
    const [exampleFailed, setExampleFailed] = createSignal(false);
    const [opening, setOpening] = createSignal<string | null>(null);
    function tryExample() {
        const target = openExample(t, props.locale, browserStorage());
        setExampleFailed(target === null);
        if (target === null) return;
        const { defId } = target;
        batch(() => {
            setExample(target);
            setPicked({ key: keyOf(target), defId });
            setMode('test');
            setOpening(defId);
        });
    }
    createEffect(() => {
        const defId = opening();
        if (defId === null) return;
        const waiting = ['loading', undefined].includes(info()?.state);
        const same = selected()?.target.defId === defId && mode() === 'test';
        if (waiting && same) return;
        setOpening(null);
        if (!same) return;
        untrack(() => void start());
        // Nút vừa bấm đã mất; nút chạy hết mờ sau lượt cập nhật này.
        queueMicrotask(() => runButton.focus());
    });

    function stop() {
        stopper.abort();
        // Kiểm thử không huỷ được giữa chừng: bỏ câu trả lời tới muộn.
        if (running()?.mode === 'test') {
            turn += 1;
            setRunning(null);
        }
    }
    onCleanup(() => {
        closed = true;
        turn += 1;
        stopper.abort();
        unsubscribe();
    });

    /** Bảng cũ có thể là của công thức khác, hay của bản trước khi sửa. */
    const pickable = ({ settings, result }: Done<SweepResult>) =>
        settings.input.defId === selected()?.target.defId &&
        result.ok &&
        Object.keys(result.cells[0]?.params ?? {}).every((name) =>
            numeric().some((input) => input.name === name),
        );
    function pick({ params, check }: Cell, { settings }: Done<SweepResult>, split: string) {
        const { defId, symbol } = settings.input;
        setOverrides({ ...overrides(), ...params });
        setChosen({ defId, rev: settings.rev, symbol, params, labels: labels(), split, check });
        setMode('test');
        setNews(t('sweep.used', { params: paramsText(params, labels(), props.locale) }));
        // Dòng vừa bấm đã mất cùng bảng.
        runButton.focus();
    }
    /** Còn dùng bộ lấy từ lượt dò, ở kết quả đang hiện hay ở các ô: nói nó được chọn thế nào. */
    const chosenNote = () => {
        const set = chosen();
        if (set === null || mode() !== 'test') return null;
        const { symbol, split, check } = set;
        const used = [tested()?.settings, settings()].find(
            (each) =>
                each?.input.defId === set.defId &&
                Object.entries(set.params).every(
                    ([name, value]) => each.input.params[name] === value,
                ),
        );
        if (!used) return null;
        const params = paramsText(set.params, set.labels, props.locale);
        const here = used.input.symbol === symbol;
        return [
            t(here ? 'sweep.chosenHere' : 'sweep.chosenElsewhere', { params, symbol }),
            ...(check && used.rev === set.rev
                ? [
                      t('sweep.chosenCheck', {
                          symbol,
                          split: day(split),
                          profit: percent(check.totalReturn, props.locale),
                          count: check.trades,
                      }),
                  ]
                : []),
        ].join(' ');
    };

    /* ----------------------------------------------------------------- vẽ */

    const day = (iso: string) => writeDate(iso, props.locale);
    const ProblemNote = (own: { problem: Problem }) => (
        <div class="tester-problem">
            <p>{own.problem.text}</p>
            <Show when={own.problem.example}>
                <pre>{EXAMPLE}</pre>
            </Show>
            <Show when={own.problem.start}>
                <p>{t('tester.example')}</p>
                <button
                    type="button"
                    class="btn btn-primary"
                    disabled={loaded() === null || running() !== null}
                    onClick={onePress(tryExample)}
                >
                    {t('tester.tryExample')}
                </button>
                <Show when={exampleFailed()}>
                    <p role="alert">{t('tester.exampleFailed', { max: MAX_DRAFTS })}</p>
                </Show>
                <a class="tester-link" href={`${localePath(props.locale, '/library')}?signal=BUY`}>
                    {t('tester.library')}
                </a>
            </Show>
            <Show when={own.problem.signIn}>
                <a
                    class="tester-link"
                    href={`${localePath(props.locale, '/account/sign-in')}?next=${encodeURIComponent(location.pathname + location.search)}`}
                >
                    {t('tester.signIn')}
                </a>
            </Show>
        </div>
    );
    /** Tên, khoảng ngày và phần thân của một kết quả, mờ đi khi cài đặt đã khác. */
    const Outcome = <Result extends TestResult | SweepResult>(own: {
        done: Done<Result>;
        dates(result: Result): string;
        children(result: Result): JSX.Element;
    }) => (
        <>
            <Show when={stale() && running() === null}>
                <div class="tester-stale" role="status">
                    <p>{t('tester.stale')}</p>
                    <button
                        type="button"
                        class="btn btn-secondary"
                        disabled={!canRun()}
                        onClick={() => {
                            // Nút này biến mất khi chạy.
                            runButton.focus();
                            void start();
                        }}
                    >
                        {t('tester.again')}
                    </button>
                </div>
            </Show>
            <div class="tester-outcome" classList={{ old: stale() || running() !== null }}>
                <div class="tester-line">
                    <h3>
                        {t('tester.result', {
                            name: own.done.settings.name,
                            symbol: own.done.settings.input.symbol,
                            timeframe: frameName(own.done.settings.input.timeframe),
                        })}
                    </h3>
                    <Show when={own.done.result.ok && own.done.result}>
                        {(result) => <p class="tester-note">{own.dates(result() as Result)}</p>}
                    </Show>
                    <p class="tester-note">
                        {[
                            paramsText(own.done.fixed, own.done.settings.labels, props.locale),
                            rulesText(own.done.settings.input.rules, t, props.locale, true),
                        ]
                            .filter(Boolean)
                            .join('. ')}
                    </p>
                </div>
                {own.done.result.ok ? (
                    <>
                        <Show when={own.done.result.unit === 'POINT'}>
                            <p class="tester-note warn">{t('tester.notTradable')}</p>
                        </Show>
                        <Show
                            when={own.done.result.unit === 'VND' && own.done.result.from < '2016'}
                        >
                            <p class="tester-note">{t('tester.oldRules')}</p>
                        </Show>
                        {own.children(own.done.result)}
                    </>
                ) : (
                    <ProblemNote problem={explain(own.done.result.reason, own.done.result)} />
                )}
            </div>
        </>
    );

    return (
        <section
            ref={root}
            class="tester"
            aria-label={t('tester.title')}
            onInput={() => {
                setFixFirst(false);
                setNews(null);
            }}
        >
            <div class="tester-side">
                <div class="tester-settings">
                    <div class="tester-line">
                        <div class="tester-choice" role="group" aria-label={t('tester.mode')}>
                            <For each={MODES}>
                                {(each) => (
                                    <button
                                        type="button"
                                        class="tab"
                                        aria-pressed={mode() === each}
                                        onClick={() => setMode(each)}
                                    >
                                        {t(`tester.mode.${each}`)}
                                    </button>
                                )}
                            </For>
                        </div>
                        <Show when={props.chart}>
                            {(chart) => (
                                <p class="tester-market">
                                    {t('tester.market', {
                                        symbol: chart().symbol,
                                        timeframe: frameName(chart().timeframe),
                                    })}
                                </p>
                            )}
                        </Show>
                    </div>
                    <div class="tester-pair">
                        <Show when={selected()}>
                            <label class="props-field">
                                <span class="props-label">{t('tester.formula')}</span>
                                <select
                                    class="sel"
                                    onChange={(e) => {
                                        const option = options()[e.currentTarget.selectedIndex]!;
                                        setPicked({ key: option.key, defId: option.target.defId });
                                    }}
                                >
                                    <For each={options()}>
                                        {(option) => (
                                            <option
                                                value={option.key}
                                                selected={option.key === selectedKey()}
                                            >
                                                {optionName(option)}
                                            </option>
                                        )}
                                    </For>
                                </select>
                            </label>
                        </Show>
                        <label class="props-field">
                            <span class="props-label">{t('tester.years')}</span>
                            <select
                                class="sel"
                                value={years()}
                                onChange={(e) => setYears(e.currentTarget.value as Years)}
                            >
                                <For each={['1', '3', '5', '10', 'all'] as const}>
                                    {(each) => (
                                        <option value={each} selected={each === years()}>
                                            {t(`tester.years.${each}`)}
                                        </option>
                                    )}
                                </For>
                            </select>
                        </label>
                    </div>
                    <RulesForm
                        locale={props.locale}
                        t={t}
                        tt={tt}
                        rules={rules()}
                        onRules={(next) => {
                            setRules(next);
                            saveRules(next);
                        }}
                    />
                    <Show when={mode() === 'sweep' && formula()}>
                        <SweepAxes
                            locale={props.locale}
                            t={t}
                            inputs={numeric()}
                            labels={labels()}
                            params={params()}
                            axes={axes()}
                            onAxes={setAxes}
                        />
                    </Show>
                    <Show when={selectedKey()} keyed>
                        <Show when={fixed().length > 0}>
                            <fieldset class="tester-params">
                                <legend class="props-label">{t('tester.params')}</legend>
                                <div class="tester-fields">
                                    <For each={fixed()}>
                                        {(input) => (
                                            <InputControl
                                                input={input}
                                                value={params()[input.name] ?? ''}
                                                label={labelOf(input.name)}
                                                locale={props.locale}
                                                t={tt}
                                                onValue={(value) =>
                                                    setOverrides({
                                                        ...overrides(),
                                                        [input.name]: value,
                                                    })
                                                }
                                            />
                                        )}
                                    </For>
                                </div>
                                <p class="tester-note">{t('tester.paramsNote')}</p>
                            </fieldset>
                        </Show>
                    </Show>
                    <p class="tester-note">{t('tester.fills')}</p>
                    <p class="tester-note">{t('tester.fullHistory')}</p>
                </div>
                <div class="tester-run">
                    <Show when={mode() === 'sweep' && formula() && running() === null}>
                        <p
                            class="tester-note"
                            classList={{ warn: plan()?.ok === false }}
                            role="status"
                        >
                            {planText()}
                        </p>
                        <Show when={formula()?.server}>
                            <p class="tester-note">
                                {t('tester.server', { max: LIMITS.serverCells })}
                            </p>
                        </Show>
                    </Show>
                    <Show when={running()?.total ? running() : null}>
                        {(now) => (
                            <>
                                <progress
                                    max={now().total}
                                    value={now().done}
                                    aria-label={t('tester.running')}
                                />
                                <p class="tester-note">
                                    {t('sweep.progress', {
                                        done: now().done,
                                        total: now().total,
                                    })}
                                </p>
                            </>
                        )}
                    </Show>
                    <p class="tester-note" role="status">
                        {running()
                            ? t('tester.running')
                            : fixFirst()
                              ? t('tester.fixFirst')
                              : news()}
                    </p>
                    {/* Một nút cho cả hai việc, để tiêu điểm không mất khi đổi chữ. */}
                    <button
                        ref={runButton}
                        type="button"
                        class="btn btn-primary"
                        disabled={running() === null && !canRun()}
                        // Lần thứ hai của một cú bấm đúp sẽ dừng việc vừa chạy.
                        onClick={onePress(() => (running() ? stop() : void start()))}
                    >
                        {running()
                            ? t('sweep.stop')
                            : t(mode() === 'test' ? 'tester.run' : 'sweep.run')}
                    </button>
                </div>
            </div>
            <div class="tester-results">
                <div class="tester-warnings">
                    <p>{t('tester.past')}</p>
                    <p>{t('tester.notModelled')}</p>
                    <Show when={mode() === 'sweep'}>
                        <p>{t('sweep.best')}</p>
                        <p>{t('sweep.repeat')}</p>
                    </Show>
                    <Show when={chosenNote()}>{(note) => <p class="warn">{note()}</p>}</Show>
                </div>
                <div class="tester-report">
                    <Show
                        when={!loadFailed()}
                        fallback={
                            <div class="tester-problem">
                                <p role="alert">{t('tester.loadFailed')}</p>
                                <button
                                    type="button"
                                    class="btn btn-secondary"
                                    onClick={() => void open()}
                                >
                                    {t('tester.retry')}
                                </button>
                            </div>
                        }
                    >
                        <Show when={problem()}>{(now) => <ProblemNote problem={now()} />}</Show>
                        <Show when={problem() === null && last() === null && running() === null}>
                            <p class="tester-note">{t('tester.none')}</p>
                        </Show>
                        <Show when={mode() === 'test' && tested()}>
                            {(done) => (
                                <Outcome
                                    done={done()}
                                    dates={({ from, to }) =>
                                        t('tester.range', { from: day(from), to: day(to) })
                                    }
                                >
                                    {(result) => (
                                        <TestReport locale={props.locale} t={t} result={result} />
                                    )}
                                </Outcome>
                            )}
                        </Show>
                        <Show when={mode() === 'sweep' && swept()}>
                            {(done) => (
                                <Outcome
                                    done={done()}
                                    dates={({ from, to, split }) =>
                                        t('sweep.split', {
                                            from: day(from),
                                            to: day(to),
                                            split: day(split),
                                        })
                                    }
                                >
                                    {(result) => (
                                        <SweepTable
                                            locale={props.locale}
                                            t={t}
                                            result={result}
                                            labels={done().settings.labels}
                                            onPick={
                                                pickable(done())
                                                    ? (cell) => pick(cell, done(), result.split)
                                                    : undefined
                                            }
                                        />
                                    )}
                                </Outcome>
                            )}
                        </Show>
                    </Show>
                </div>
            </div>
        </section>
    );
}
