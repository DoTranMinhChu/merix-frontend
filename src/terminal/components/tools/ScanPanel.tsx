/**
 * Bảng lọc mã: chọn điều kiện, máy chủ chạy nó trên mọi cổ phiếu. Không bao giờ tự chạy. Kết quả ghi
 * rõ của điều kiện và phiên nào, nên đổi cài đặt không làm nó thành sai; lượt mới xong thì thay nó.
 */
import { NO_VALUE } from '@core/i18n/format';
import {
    createEffect,
    createMemo,
    createSignal,
    mergeProps,
    on,
    onCleanup,
    Show,
    type JSX,
} from 'solid-js';
import { localePath, type Locale } from '@core/i18n';
import { createToolsClient } from '../../../tools/client';
import type { ScanRequest, ScanStatus } from '../../../tools/types';
import type { Workbench } from '../../formula/protocol';
import type { IndicatorInstance, WantedIndicator } from '../../indicators/instance';
import { writeDate } from '../../i18n/dates';
import { editorT, type EditorKey } from '../../i18n/editor';
import { formatNumber } from '../../i18n/numbers';
import { FAILURES, scanT, scanVi, waitText, type ScanKey } from '../../i18n/scan';
import { createScanRun, lastBarOpen, type ScanState } from '../../tools/scan';
import { createFormulaPicker, withInputs } from './FormulaPicker';
import { createLasting } from './kept';
import { onePress } from './press';
import { ScanTable } from './ScanTable';
import type { ToolTarget } from './types';
import '../../styles/scan.css';

export interface ScanPanelProps {
    locale: Locale;
    target: ToolTarget | null;
    signedIn: boolean;
    loadHost(): Promise<Workbench>;
    /** Chỉ báo người dùng có ở biểu đồ bên cạnh; không có biểu đồ thì bỏ trống. */
    chartIndicators?: (() => readonly IndicatorInstance[]) | undefined;
    /** Vào danh mục đang mở; mã đã có hay danh mục đầy thì bỏ qua, so `watchlist()` trước và sau. */
    addToWatchlist(symbols: readonly string[]): void;
    /** Khỏi danh mục đang mở. */
    removeFromWatchlist(symbols: readonly string[]): void;
    /** Mã của danh mục đang mở. */
    watchlist(): readonly string[];
    /** Danh mục đang mở là cái nào, và tên của nó. */
    watchlistId: string;
    watchlistName: string;
    /** Bảng kết quả vừa có danh sách khác, theo thứ tự đang hiện. */
    onListed?(): void;
    /** Kết quả đang hiện là của các chỉ báo này: biểu đồ bật chúng lên được. */
    onRan?(indicators: readonly WantedIndicator[]): void;
}

const TIMEFRAMES = ['1D', '1W', '1M'] as const;
const WITHIN = [1, 3, 5, 10, 20] as const;
/** Trình đọc màn hình nghe tiến độ sau mỗi phần tư, không phải mỗi giây. */
const SPOKEN_STEPS = 4;
/** Hỏng vì máy chủ bận hay mất mạng: hỏi lại y như cũ là đủ. */
const PASSING = new Set([
    'LOST',
    'RUNNER_UNAVAILABLE',
    'UNAVAILABLE',
    'DATABASE_BUSY',
    'RATE_LIMITED',
    'SCAN_QUEUE_FULL',
    'SCAN_BUSY',
    'BARS_CHANGED',
    'NETWORK',
]);

/** Điều kiện của một lượt lọc, như lúc bấm. */
interface Asked {
    readonly name: string;
    readonly preset: boolean;
    readonly indicators: readonly WantedIndicator[];
    readonly request: ScanRequest;
}
interface Problem {
    readonly text: string;
    readonly signIn?: boolean;
    readonly again?: boolean;
}

export function ScanPanel(props: ScanPanelProps): JSX.Element {
    const { locale } = props;
    const [t, et] = [scanT(locale), editorT(locale)];
    const count = (value: number) => formatNumber(value, locale);
    let side!: HTMLDetailsElement;

    const [timeframe, setTimeframe] = createLasting<ScanRequest['timeframe']>('timeframe', '1D');
    const [within, setWithin] = createLasting<number>('within', 1);
    const picker = createFormulaPicker(
        mergeProps(props, {
            frame: () => ({ timeframe: timeframe(), within: within() }),
            onEnter: () => busy() || known()?.signIn || void start(),
        }),
    );

    /* ---------------------------------------------------------------- chạy */

    const [state, setState] = createSignal<ScanState>({ phase: 'idle' });
    /** Đang mở công thức, trước khi gửi. */
    const [opening, setOpening] = createSignal(false);
    const [refused, setRefused] = createSignal<Problem | null>(null);
    const [found, setFound] = createLasting<{ asked: Asked; status: ScanStatus } | null>(
        'found',
        null,
    );
    // Kết quả của lần mở trước.
    if (found()) props.onRan?.(found()!.asked.indicators);
    let asked: Asked | null = null;
    const run = createScanRun(createToolsClient(), (next) => {
        setState(next);
        if (next.phase !== 'done') return;
        setFound({ asked: asked!, status: next.status });
        props.onRan?.(asked!.indicators);
        // Kết quả lên ngay dưới tên điều kiện; nút vừa bấm bị giấu thì tiêu điểm về chỗ mở lại.
        const leaving = side.contains(document.activeElement);
        side.open = false;
        if (leaving) side.querySelector('summary')!.focus();
    });
    let turn = 0;
    onCleanup(() => {
        turn += 1;
        run.dispose();
    });

    const busy = () => opening() || state().phase === 'busy';
    const guest = (): Problem => ({ text: t('scan.guest'), signIn: true });
    /** Vì sao chưa chạy được, biết trước khi bấm. */
    const known = createMemo((): Problem | null => {
        const source = picker.source();
        if (source?.hidden() && !props.signedIn) return guest();
        const why = source?.problem?.();
        return why ? { text: why } : null;
    });

    // Lời từ chối là của công thức vừa chọn trước đó.
    createEffect(on(picker.source, () => setRefused(null), { defer: true }));

    function begin(next: Asked) {
        asked = next;
        setRefused(null);
        run.start(next.request);
    }
    async function start() {
        const source = picker.source();
        if (source === null) {
            // Chưa có gì để chạy: đưa tới ô sai, không thì ô chọn nguồn.
            const wrong = side.querySelector<HTMLElement>('[aria-invalid="true"]');
            if (!wrong) {
                setState({ phase: 'idle' });
                setRefused({ text: t('scan.chooseFirst') });
            }
            return (wrong ?? side.querySelector('select'))?.focus();
        }
        const mine = ++turn;
        const settings = { timeframe: timeframe(), within: within() };
        setRefused(null);
        setOpening(true);
        const got = await source.formula();
        if (mine !== turn) return;
        if (!got.ok || (got.hidden && !props.signedIn)) {
            // Lỗi của lượt trước không còn là chuyện đang nói.
            setState({ phase: 'idle' });
            setRefused(got.ok ? guest() : { text: got.text });
        } else
            begin({
                name: withInputs(source.name(), got.params, locale),
                preset: source.preset,
                indicators: source.indicators,
                request: { target: got.target, params: got.params, ...settings },
            });
        setOpening(false);
    }
    function stop() {
        turn += 1;
        setOpening(false);
        run.cancel();
    }

    // Có công thức mới thì mở phần cài đặt ra: kết quả bên dưới vẫn là của công thức cũ.
    createEffect(
        on(
            () => props.target,
            (target) => {
                if (target) side.open = true;
            },
        ),
    );

    /* ----------------------------------------------------------------- chữ */

    const problem = createMemo((): Problem | null => {
        const now = state();
        if (busy()) return null;
        // `known` đứng ngay dưới ô chọn, không nói hai lần.
        if (now.phase !== 'failed') return known() ? null : refused();
        const key = FAILURES[now.code] ?? 'fail.unknown';
        const text =
            key in scanVi
                ? t(key as ScanKey, { code: now.code })
                : et(key as EditorKey, { code: now.code });
        return {
            text: [
                ...(now.position ? [`${et('editor.errorAt', { ...now.position })}:`] : []),
                text,
                ...(now.retryAfter ? [waitText(now.retryAfter, t)] : []),
            ].join(' '),
            signIn: now.code === 'signIn' || now.code === 'SIGN_IN_REQUIRED',
            again: PASSING.has(now.code),
        };
    });

    /** `steps`: tiến độ làm tròn xuống còn từng ấy nấc. */
    const progress = (steps?: number): string => {
        const now = state();
        if (!busy()) return '';
        const status = now.phase === 'busy' ? now.status : null;
        if (status === null) return t('scan.opening');
        if (status.ahead > 0) return t('scan.ahead', { count: count(status.ahead) });
        const { done, total } = status;
        if (status.state === 'QUEUED' || total === 0) return t('scan.preparing');
        const told = steps
            ? Math.floor((Math.floor((done / total) * steps) / steps) * total)
            : done;
        return t('scan.progress', { done: count(told), total: count(total) });
    };
    const share = () => {
        const now = state();
        const status = now.phase === 'busy' ? now.status : null;
        return status && status.total > 0 ? status.done / status.total : undefined;
    };

    const summary = (status: ScanStatus, { request }: Asked): string => {
        const { session, total, rows, skipped, failed, current } = status;
        const numbers = {
            session: session === null ? NO_VALUE : writeDate(session, locale),
            count: count(rows.length),
            total: count(total),
        };
        const all = rows.length > 0 && rows.length === total - failed;
        const some = request.within > 1 ? 'scan.matchedWithin' : 'scan.matched';
        const parts = [t(all ? 'scan.matchedAll' : some, numbers)];
        const say = (key: ScanKey, value: number) => {
            if (value > 0) parts.push(t(key, { count: count(value) }));
        };
        say('scan.quiet', skipped.quiet);
        say('scan.adjusting', skipped.adjusting);
        say('scan.broken', failed);
        say('scan.behind', total - current);
        if (session !== null && lastBarOpen(session, request.timeframe, Date.now()))
            parts.push(t('scan.openBar'));
        return parts.join(' ');
    };

    // Memo: cùng câu thì vùng đọc không đổi, và không có gì được đọc lại.
    const spoken = createMemo(() => {
        const now = found();
        return now !== null && !busy() && state().phase === 'done'
            ? summary(now.status, now.asked)
            : progress(SPOKEN_STEPS);
    });

    /** Đăng nhập xong thì về đúng trang này, với công thức đang chọn. */
    const signInHref = () => {
        const link = picker.source()?.link;
        const next = `${location.pathname}${location.search}${link ? `#scan=${link}` : ''}`;
        return `${localePath(locale, '/account/sign-in')}?next=${encodeURIComponent(next)}`;
    };
    const Notice = (notice: { problem: Problem }) => (
        <div class="scan-problem" role="alert">
            <p>{notice.problem.text}</p>
            <Show when={notice.problem.signIn}>
                <a class="scan-link" href={signInHref()}>
                    {t('scan.signIn')}
                </a>
            </Show>
            <Show when={notice.problem.again && asked}>
                {(last) => (
                    <button type="button" class="btn btn-secondary" onClick={() => begin(last())}>
                        {t('scan.again')}
                    </button>
                )}
            </Show>
        </div>
    );

    return (
        <section class="scan" aria-label={t('scan.title')}>
            <details class="scan-side" ref={side} open={found() === null}>
                <summary>{t('scan.settings')}</summary>
                <div class="scan-settings">
                    {picker.view()}
                    <div class="scan-pair">
                        <label class="props-field">
                            <span class="props-label">{t('scan.timeframe')}</span>
                            <select
                                onChange={(event) =>
                                    setTimeframe(
                                        event.currentTarget.value as ScanRequest['timeframe'],
                                    )
                                }
                            >
                                {TIMEFRAMES.map((each) => (
                                    <option value={each} selected={each === timeframe()}>
                                        {t(`scan.timeframe.${each}`)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label class="props-field">
                            <span class="props-label">{t('scan.within')}</span>
                            <select
                                onChange={(event) => setWithin(Number(event.currentTarget.value))}
                            >
                                {WITHIN.map((each) => (
                                    <option value={each} selected={each === within()}>
                                        {t('scan.withinBars', { count: each })}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <Show when={known()}>{(now) => <Notice problem={now()} />}</Show>
                </div>
                <div class="scan-run">
                    {/* Một nút cho hai việc: chạy xong hay dừng thì tiêu điểm vẫn ở đó. */}
                    <button
                        type="button"
                        class="btn btn-primary"
                        disabled={!busy() && known()?.signIn}
                        // Nửa sau của một cú bấm đúp không được dừng thứ nửa đầu vừa chạy.
                        onClick={onePress(() => (busy() ? stop() : void start()))}
                    >
                        {t(busy() ? 'scan.stop' : 'scan.run')}
                    </button>
                    <Show when={!props.signedIn && !known()?.signIn && !problem()?.signIn}>
                        <p class="scan-note">
                            <a class="scan-link" href={signInHref()}>
                                {t('scan.signIn')}
                            </a>{' '}
                            {t('scan.signInGives')}
                        </p>
                    </Show>
                </div>
            </details>
            <div class="scan-results">
                <p class="sr-only" role="status">
                    {spoken()}
                </p>
                <Show when={busy()}>
                    <div class="scan-progress">
                        <span>{progress()}</span>
                        {/* `value` không nhận `undefined`: trình duyệt ném lỗi. */}
                        <Show
                            when={share() !== undefined}
                            fallback={<progress aria-label={t('scan.title')} />}
                        >
                            <progress value={share() ?? 0} aria-label={t('scan.title')} />
                        </Show>
                    </div>
                </Show>
                <Show when={problem()}>{(now) => <Notice problem={now()} />}</Show>
                <Show
                    when={found()}
                    fallback={
                        <Show when={!busy() && problem() === null}>
                            <p class="scan-empty">{t('scan.start')}</p>
                        </Show>
                    }
                >
                    {(now) => (
                        <>
                            <div class="scan-about">
                                <h3>
                                    {t('scan.result', {
                                        name: now().asked.name,
                                        timeframe: t(
                                            `scan.timeframe.${now().asked.request.timeframe}`,
                                        ).toLowerCase(),
                                        within: now().asked.request.within,
                                    })}
                                </h3>
                                <p>
                                    {summary(now().status, now().asked)}{' '}
                                    <span class="scan-note">{t('scan.units')}</span>
                                </p>
                            </div>
                            <ScanTable
                                locale={locale}
                                result={now().status}
                                timeframe={now().asked.request.timeframe}
                                within={now().asked.request.within}
                                preset={now().asked.preset}
                                onListed={props.onListed}
                                addToWatchlist={props.addToWatchlist}
                                removeFromWatchlist={props.removeFromWatchlist}
                                watchlist={props.watchlist}
                                watchlistId={props.watchlistId}
                                watchlistName={props.watchlistName}
                            />
                        </>
                    )}
                </Show>
            </div>
        </section>
    );
}
