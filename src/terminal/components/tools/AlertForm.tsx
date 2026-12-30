/**
 * Biểu mẫu đặt hay sửa một cảnh báo. Giá gần nhất, mốc giá và mức của đường vẽ ở phiên tới đọc từ lịch
 * sử ngày dùng chung với biểu đồ. Bản đang điền của cảnh báo mới được giữ qua lần tải lại và lần đăng
 * nhập; hỏng ở đâu thì biểu mẫu cũng ở lại.
 */
import {
    createEffect,
    createSignal,
    createUniqueId,
    For,
    onCleanup,
    onMount,
    Show,
    type JSX,
} from 'solid-js';
import type { AlertCondition } from '@merix/analysis';
import { sessionDate } from '@merix/market';
import type { ToolsClient } from '../../../tools/client';
import type { AlertView, FormulaTarget } from '../../../tools/types';
import {
    BASIS_CHANGED,
    dailyHistory,
    forgetDailyHistory,
    type DailyHistory,
} from '../../data/merixBars';
import { handedProblem } from '../../editor/handover';
import type { UserDefId, Workbench } from '../../formula/protocol';
import { terminalT } from '../../i18n';
import { alertErrorText, alertsT, isUnsure } from '../../i18n/alerts';
import { parseNumber } from '../../i18n/numbers';
import { failureText } from '../../indicators/lines';
import { builtinById } from '../../indicators/registry';
import { placementOf } from '../../indicators/resolve';
import { isUserDefId, userInfo } from '../../indicators/user';
import {
    alertInput,
    alertPatch,
    CONDITIONS,
    conditionOf,
    describeAlert,
    dropForm,
    formOf,
    isFar,
    keepForm,
    levelText,
    nextLevel,
    savesActive,
    SESSIONS,
    TOTAL_EXAMPLE,
    type AlertForm as FormState,
    type AlertPrices,
    type AlertProblems,
    type KeptForm,
} from '../../tools/alerts';
import { Icon } from '../icons';
import { echoNumber } from '../numberText';
import type { AlertsPanelProps } from './AlertsPanel';
import type { AlertDraft } from './types';

/** Biểu mẫu đang mở: một cảnh báo mới, có khi lấy lại từ `sessionStorage`, hoặc một cái đang sửa. */
export type FormSubject =
    | { readonly draft: AlertDraft; readonly kept?: KeptForm; readonly alert?: undefined }
    | { readonly alert: AlertView; readonly draft?: undefined; readonly kept?: undefined };

export interface AlertFormProps extends Pick<
    AlertsPanelProps,
    'locale' | 'signedIn' | 'lastClose' | 'loadHost'
> {
    subject: FormSubject;
    owner: number | null;
    tools: ToolsClient;
    /** Đang có bao nhiêu cảnh báo, khi đã biết. */
    counts(): { count: number; formulas: number } | null;
    /** Chờ các lệnh xoá đang hẹn: chúng chiếm chỗ trong hạn mức. */
    beforeSend(): Promise<void>;
    /** Có gì để mất: đã điền khác lúc mở, hay đang gửi. */
    onTouched(touched: boolean): void;
    onSaved(alert: AlertView): void;
    onRefused(code: string): void;
    onClose(): void;
    /** Phiên đăng nhập đã hết: bản đang điền ở lại, lưu được sau khi đăng nhập ở thẻ khác. */
    signedOut: boolean;
    signInLink(text: string): JSX.Element;
}

const EMPTY: Omit<FormState, 'against'> = {
    condition: null,
    level: '',
    repeat: false,
    expiresOn: '',
    message: '',
};

/** Phần của khung cuộn mà bàn phím điện thoại đang che: chân biểu mẫu đứng trên nó. */
function followKeyboard(form: HTMLElement): void {
    const view = window.visualViewport;
    if (!view) return;
    let scroller: HTMLElement = form;
    while (scroller.parentElement && !/auto|scroll/.test(getComputedStyle(scroller).overflowY))
        scroller = scroller.parentElement;
    const cover = () => {
        const { bottom } = scroller.getBoundingClientRect();
        // Phóng to bằng hai ngón tay cũng làm khung nhìn nhỏ lại, mà không che gì.
        const covered = view.scale === 1 ? bottom - view.offsetTop - view.height : 0;
        form.style.setProperty('--covered', `${Math.max(0, covered)}px`);
    };
    view.addEventListener('resize', cover);
    view.addEventListener('scroll', cover);
    onCleanup(() => {
        view.removeEventListener('resize', cover);
        view.removeEventListener('scroll', cover);
    });
}

export function AlertForm(props: AlertFormProps): JSX.Element {
    const t = alertsT(props.locale);
    const { locale, tools } = props;
    const { draft, kept, alert } = props.subject;
    const symbol = (draft ?? alert).symbol;
    const kind = (draft ?? alert).kind;
    const target = draft && 'target' in draft ? draft.target : null;
    const blocked = draft && 'daily' in draft && !draft.daily;
    const id = createUniqueId();
    const field = (name: string) => `${id}-${name}`;
    let form!: HTMLFormElement;
    let expiry!: HTMLInputElement;
    let alive = true;
    onCleanup(() => (alive = false));

    // ── Giá ────────────────────────────────────────────────────────────────────────────────────

    let history: DailyHistory;
    const [loaded, setLoaded] = createSignal<Pick<
        DailyHistory,
        'priceBasis' | 'unit' | 'bars'
    > | null>(null);
    const load = async (again = true): Promise<void> => {
        const asked = (history = dailyHistory(symbol));
        try {
            await asked.ensure(Infinity, SESSIONS);
        } catch (error) {
            if (again && (error as { code?: string }).code === BASIS_CHANGED) return load(false);
            return;
        }
        const bars = asked.bars();
        if (alive) setLoaded({ priceBasis: asked.priceBasis, unit: asked.unit, bars: () => bars });
    };
    void load();

    /**
     * Mốc giá của ô được bấm: hình vẽ và mức lấy từ biểu đồ đúng với mốc ấy, dù sau đó biểu đồ tải lại
     * theo mốc mới. `undefined`: không lấy gì từ biểu đồ, dùng mốc của lịch sử vừa tải.
     */
    const [seen, setSeen] = createSignal(
        kept ? kept.basis : draft && 'priceBasis' in draft ? draft.priceBasis : undefined,
    );
    const basis = () => {
        const fixed = seen();
        return fixed === undefined ? loaded()?.priceBasis : fixed;
    };
    /** Lịch sử theo đúng mốc đang dùng. */
    const fresh = () => {
        const now = loaded();
        return now && now.priceBasis === basis() ? now : null;
    };
    const line = () => {
        const now = fresh();
        return draft?.kind === 'DRAWING' && !blocked && now
            ? nextLevel(draft.geometry, now.bars())
            : null;
    };
    const prices = (): AlertPrices => {
        const latest = loaded()?.bars().at(-1);
        return {
            basis: basis(),
            last: fresh()?.bars().at(-1)?.close ?? props.lastClose(symbol),
            session: latest ? sessionDate(latest.time) : null,
            line: line(),
        };
    };

    // ── Ô nhập ─────────────────────────────────────────────────────────────────────────────────

    const start: Omit<FormState, 'against'> =
        kept?.form ??
        (alert
            ? formOf(alert, locale)
            : draft.kind === 'PRICE' && draft.level !== null
              ? { ...EMPTY, level: levelText(draft.level, locale) }
              : EMPTY);
    const [typed, setTyped] = createSignal(start);
    const compared = alert ? formOf(alert, locale).against : (kept?.form.against ?? null);
    const [against, setAgainst] = createSignal<FormState['against'] | null>(compared);
    const touched = () =>
        kept?.touched ||
        against() !== compared ||
        (Object.keys(start) as (keyof typeof start)[]).some(
            (name) => typed()[name] !== start[name],
        );
    const isOwnPane = () => target && placementOf({ id: '', defId: target.defId }) === 'own';
    /** Chỉ báo cộng dồn (OBV): máy chủ từ chối mức cố định. Bản ẩn thì ở đây không biết trước. */
    const cumulative = () => {
        if (kind !== 'INDICATOR' || !target) return false;
        const { defId } = target;
        if (!isUserDefId(defId)) return builtinById(defId)?.source?.includes('cum(') === true;
        const info = userInfo(defId);
        return info.state === 'ready' && info.runningTotal === true;
    };
    /** Ở khung riêng thì nó cũng không cùng đơn vị với giá: không còn gì để so. */
    const incomparable = () => cumulative() && isOwnPane();
    const state = (): FormState => ({
        ...typed(),
        against: cumulative()
            ? 'close'
            : (against() ??
              // Vẽ chung khung giá thì so được với giá; khung riêng (RSI) thì so với một con số.
              (isOwnPane() ? 'level' : 'close')),
    });
    const [problems, setProblems] = createSignal<AlertProblems>({});
    const [refusal, setRefusal] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);
    // Đang gửi cũng vậy: gửi hỏng thì bản này phải còn.
    createEffect(() => props.onTouched(touched() || busy()));
    const change = (patch: Partial<typeof start>) => {
        setTyped((now) => ({ ...now, ...patch }));
        setProblems((now) => {
            const left = { ...now };
            for (const name of Object.keys(patch)) delete left[name as keyof AlertProblems];
            return left;
        });
    };
    const levelled = () =>
        kind === 'PRICE' || (kind === 'INDICATOR' && state().against === 'level');
    const condition = () =>
        draft ? conditionOf(draft, state(), prices()) : (state().condition ?? CONDITIONS[0]);
    const far = () => kind === 'PRICE' && isFar(parseNumber(state().level), prices().last);

    // ── Giữ bản đang điền ──────────────────────────────────────────────────────────────────────

    // Từ trình soạn thì mã đã đi cùng. Từ biểu đồ thì mã sau `custom:` đổi theo bản nháp: giữ chính mã lúc
    // bấm nút. `lib:` là một bản đã đăng, không đổi, và chỉ báo dựng sẵn cũng vậy.
    const source = target?.source;
    const editable =
        source === undefined &&
        target &&
        isUserDefId(target.defId) &&
        target.defId.startsWith('custom:');
    const [snapshot, setSnapshot] = createSignal(kept?.target);
    /** Mã đã khác lúc bấm nút, hay không còn cách nào biết: tên cũ không được đi với mã mới. */
    const [stale, setStale] = createSignal(Boolean(editable && kept && !kept.target));
    const isStale = (host: Workbench): boolean => {
        if (!editable || kept?.target) return false;
        if (host.info(target.defId as UserDefId).rev !== (draft as { rev: number }).rev) {
            setStale(true);
            setSnapshot(undefined);
        }
        return stale();
    };
    const outdated = () => {
        const why = handedProblem(source) ?? (stale() ? 'changed' : null);
        return why && t(`alerts.error.${why}`);
    };
    let written: string | null = null;
    if (draft)
        createEffect(() => {
            written = keepForm({
                owner: props.owner,
                draft,
                form: state(),
                touched: touched(),
                basis: basis(),
                target: snapshot(),
            });
        });
    async function targetOf(): Promise<{ target: FormulaTarget } | { error: string }> {
        if (source !== undefined) return { target: { source } };
        if (kept?.target) return { target: kept.target };
        const { defId } = target!;
        const failed = (reason: Parameters<typeof failureText>[0]) => ({
            error: t('alerts.error.formula', {
                reason: failureText(reason, terminalT(locale), defId),
            }),
        });
        try {
            const host = await props.loadHost();
            const found = await host.serverTarget(defId);
            // So sau khi có mã: mã và `rev` của host đổi cùng lúc.
            if (isStale(host)) return { error: t('alerts.error.changed') };
            return 'ok' in found ? failed(found.reason) : { target: found.target };
        } catch {
            return failed('offline');
        }
    }
    if (editable && !kept) {
        void targetOf().then((found) => 'target' in found && setSnapshot(found.target));
        let unwatch: (() => void) | undefined;
        onCleanup(() => unwatch?.());
        props.loadHost().then(
            (host) => {
                if (alive) unwatch = host.onChange((id) => id === target.defId && isStale(host));
            },
            // Không nạp được thì lúc lưu sẽ nói.
            () => {},
        );
    }

    onMount(() => {
        followKeyboard(form);
        const level = document.getElementById(field('level')) as HTMLInputElement | null;
        // Ô mức còn trống là việc duy nhất phải làm; còn lại thì đừng bật bàn phím điện thoại.
        (level?.value === '' ? level : form).focus();
    });

    // ── Lưu ────────────────────────────────────────────────────────────────────────────────────

    const reject = (found: AlertProblems) => {
        setProblems(found);
        if (found.prices) void load();
        const first = (['level', 'expiresOn', 'message'] as const).find((name) => found[name]);
        if (first) document.getElementById(field(first))?.focus();
    };
    const refuse = async (res: { code: string; retryAfter?: number }) => {
        const { code } = res;
        const now = code === 'ALERT_LIMIT' ? props.counts() : null;
        setRefusal(
            code === 'NOT_FOUND' && alert
                ? t('alerts.error.gone')
                : alert && isUnsure(code)
                  ? t('alerts.error.unsureEdit')
                  : code === BASIS_CHANGED && kind === 'DRAWING'
                    ? t('alerts.error.basisLine')
                    : [alertErrorText(res, locale), now && t('alerts.error.limitNow', now)]
                          .filter(Boolean)
                          .join(' '),
        );
        if (code !== BASIS_CHANGED) return;
        forgetDailyHistory(history);
        // Đường vẽ thì không tự đổi theo mốc mới được: để nguyên, máy chủ sẽ từ chối tiếp.
        if (kind !== 'DRAWING') setSeen(undefined);
        setLoaded(null);
        await load();
    };

    const submit = async (event: Event) => {
        event.preventDefault();
        if (busy() || blocked || incomparable() || outdated() || !props.signedIn) return;
        const made = draft
            ? alertInput(draft, state(), prices(), locale)
            : alertPatch(alert, state(), prices(), locale);
        setProblems({});
        setRefusal(null);
        // Ngày gõ dở có giá trị rỗng, như không đặt hạn.
        const { badInput } = expiry.validity;
        if (badInput || 'problems' in made)
            return reject({
                ...('problems' in made && made.problems),
                ...(badInput && { expiresOn: 'alerts.problem.expiresOn' }),
            });
        if ('patch' in made && Object.keys(made.patch).length === 0) return props.onClose();

        setBusy(true);
        let send: () => ReturnType<ToolsClient['createAlert']>;
        if ('patch' in made) send = () => tools.updateAlert(alert!.alertId, made.patch);
        else {
            let { input } = made;
            if (target) {
                const found = await targetOf();
                if ('error' in found) {
                    setBusy(false);
                    return void setRefusal(found.error);
                }
                input = { ...input, target: found.target };
            }
            send = () => tools.createAlert(input);
        }
        await props.beforeSend();
        const res = await send();
        setBusy(false);
        if (res.ok) {
            dropForm(written);
            return props.onSaved(res.data);
        }
        await refuse(res);
        props.onRefused(res.code);
    };
    const close = () => {
        dropForm(written);
        props.onClose();
    };

    // ── Hiện ───────────────────────────────────────────────────────────────────────────────────

    const Field = (own: { name: string; label: string; children: JSX.Element }) => (
        <div class="props-field">
            <label class="props-label" for={field(own.name)}>
                {own.label}
            </label>
            {own.children}
        </div>
    );
    const wrong = (name: keyof AlertProblems) => (
        <Show when={problems()[name]}>
            {(key) => (
                <p id={field(`${name}-error`)} class="field-error" role="alert">
                    {t(key())}
                </p>
            )}
        </Show>
    );
    const describedBy = (name: keyof AlertProblems) =>
        problems()[name] ? field(`${name}-error`) : undefined;
    const levelLabel = () => {
        const unit = loaded()?.unit;
        return kind === 'PRICE' && unit ? t(`alerts.form.level${unit}`) : t('alerts.form.level');
    };
    /** Đặt trên gì. Điều kiện và mức đã nằm trong các ô, nên chỉ nêu tên; giá thì không cần tên. */
    const subjectName = () => {
        if (!alert) return target ? target.name : 'name' in draft && draft.name;
        if (kind === 'PRICE') return null;
        return levelled() ? alert.label : describeAlert(alert, locale);
    };

    return (
        <form
            ref={(el) => (form = el)}
            class="alert-form"
            tabIndex={-1}
            noValidate
            aria-labelledby={field('title')}
            aria-busy={busy()}
            onSubmit={(event) => void submit(event)}
        >
            <header class="alert-form-head">
                <h3 id={field('title')}>
                    {t(alert ? 'alerts.form.edit' : 'alerts.form.new', { symbol })}
                </h3>
                <button
                    type="button"
                    class="props-icon"
                    title={t('alerts.form.close')}
                    aria-label={t('alerts.form.close')}
                    disabled={busy()}
                    onClick={close}
                >
                    <Icon name="close" />
                </button>
            </header>
            <Show when={subjectName()}>
                {(name) => (
                    <p class="alert-subject">
                        <bdi>{name()}</bdi>
                    </p>
                )}
            </Show>
            <Show when={!props.signedIn}>
                <p class="alert-help">
                    {t('alerts.guest')} {t('alerts.guestKept')}
                </p>
            </Show>
            <Show when={blocked}>
                <p class="alert-warn">{t('alerts.problem.weekly')}</p>
            </Show>
            <Show when={incomparable()}>
                <p class="alert-warn">{t('alerts.form.totalOnly')}</p>
                <pre class="alert-code">{TOTAL_EXAMPLE}</pre>
            </Show>
            <Show when={draft?.kind === 'INDICATOR' && !incomparable()}>
                <Field name="against" label={t('alerts.form.against')}>
                    <select
                        class="sel"
                        id={field('against')}
                        value={state().against}
                        aria-describedby={cumulative() ? field('against-help') : undefined}
                        onChange={(event) =>
                            setAgainst(event.currentTarget.value as FormState['against'])
                        }
                    >
                        <option value="close">{t('alerts.form.against.close')}</option>
                        <Show when={!cumulative()}>
                            <option value="level">{t('alerts.form.against.level')}</option>
                        </Show>
                    </select>
                    <Show when={cumulative()}>
                        <p id={field('against-help')} class="alert-help">
                            {t('alerts.form.against.total')}
                        </p>
                    </Show>
                </Field>
            </Show>
            <Show
                when={kind !== 'FORMULA'}
                fallback={<p class="alert-help">{t('alerts.form.formula')}</p>}
            >
                <Field name="condition" label={t('alerts.form.condition')}>
                    <select
                        class="sel"
                        id={field('condition')}
                        value={condition()}
                        aria-describedby={field('condition-help')}
                        onChange={(event) =>
                            change({ condition: event.currentTarget.value as AlertCondition })
                        }
                    >
                        <For each={CONDITIONS}>
                            {(each) => <option value={each}>{t(`alerts.when.${each}`)}</option>}
                        </For>
                    </select>
                    <p id={field('condition-help')} class="alert-help">
                        {t(
                            ['ABOVE', 'BELOW'].includes(condition())
                                ? 'alerts.form.sideHelp'
                                : 'alerts.form.crossHelp',
                        )}
                    </p>
                </Field>
            </Show>
            <Show when={levelled()}>
                <Field name="level" label={levelLabel()}>
                    <input
                        id={field('level')}
                        type="text"
                        inputMode="decimal"
                        autocomplete="off"
                        value={state().level}
                        aria-invalid={problems().level !== undefined}
                        aria-describedby={describedBy('level')}
                        onInput={(event) => change({ level: event.currentTarget.value })}
                        onChange={(event) =>
                            change({ level: echoNumber(event.currentTarget.value) })
                        }
                    />
                    {wrong('level')}
                </Field>
            </Show>
            <Show when={kind === 'PRICE'}>
                <p class="alert-help">{t('alerts.form.adjusts')}</p>
            </Show>
            <Show when={kind === 'PRICE' && prices().last}>
                {(last) => (
                    <p class="alert-help">
                        {t('alerts.form.last', { close: levelText(last(), locale) })}
                    </p>
                )}
            </Show>
            {/* Luôn có mặt: câu nhắc gắn cùng lúc với vùng thì trình đọc màn hình có thể bỏ qua. */}
            <p class="alert-warn" role="status">
                {far() && t('alerts.form.far', { close: levelText(prices().last!, locale) })}
            </p>
            <Show when={draft?.kind === 'DRAWING' && !blocked}>
                <Show when={fresh()}>
                    <p class="alert-help">
                        {line() === null
                            ? t('alerts.form.lineLater')
                            : t('alerts.form.lineLevel', { level: levelText(line()!, locale) })}
                    </p>
                </Show>
                <p class="alert-help">{t('alerts.form.copied')}</p>
            </Show>
            <Show when={target}>
                <p class="alert-help">{t('alerts.form.formulaKept')}</p>
            </Show>
            <Field name="repeat" label={t('alerts.form.repeat')}>
                <select
                    class="sel"
                    id={field('repeat')}
                    value={state().repeat ? 'each' : 'once'}
                    onChange={(event) => change({ repeat: event.currentTarget.value === 'each' })}
                >
                    <option value="once">{t('alerts.form.once')}</option>
                    <option value="each">{t('alerts.form.each')}</option>
                </select>
            </Field>
            <Field name="expiresOn" label={t('alerts.form.expiresOn')}>
                <input
                    ref={(el) => (expiry = el)}
                    id={field('expiresOn')}
                    type="date"
                    // Chỉ đặt lúc mở: ghi lại giá trị rỗng giữa chừng là xoá phần ngày đang gõ dở.
                    value={start.expiresOn}
                    aria-invalid={problems().expiresOn !== undefined}
                    aria-describedby={describedBy('expiresOn')}
                    onInput={(event) => change({ expiresOn: event.currentTarget.value })}
                />
                {wrong('expiresOn')}
            </Field>
            <Field name="message" label={t('alerts.form.message')}>
                <textarea
                    id={field('message')}
                    rows={2}
                    value={state().message}
                    aria-invalid={problems().message !== undefined}
                    aria-describedby={describedBy('message')}
                    onInput={(event) => change({ message: event.currentTarget.value })}
                />
                {wrong('message')}
            </Field>
            <footer class="alert-form-foot">
                {wrong('prices')}
                <Show
                    when={
                        outdated() ||
                        refusal() ||
                        (props.signedOut && t('alerts.error.SIGN_IN_REQUIRED'))
                    }
                >
                    {(why) => (
                        <p class="field-error" role="alert">
                            {why()}
                        </p>
                    )}
                </Show>
                <p class="alerts-note">{t('alerts.note')}</p>
                <Show when={props.signedOut}>{props.signInLink(t('alerts.signIn'))}</Show>
                <Show when={props.signedIn} fallback={props.signInLink(t('alerts.signInToSave'))}>
                    <button
                        type="submit"
                        class="btn btn-primary"
                        disabled={blocked || incomparable() || outdated() !== null}
                        aria-disabled={busy()}
                    >
                        {t(
                            busy()
                                ? target
                                    ? 'alerts.form.savingFormula'
                                    : 'alerts.form.saving'
                                : !alert
                                  ? 'alerts.form.save'
                                  : savesActive(alert)
                                    ? 'alerts.form.saveResume'
                                    : 'alerts.form.saveEdit',
                        )}
                    </button>
                </Show>
            </footer>
        </form>
    );
}
