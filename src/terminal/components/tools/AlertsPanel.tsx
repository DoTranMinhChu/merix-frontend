/**
 * Trang cảnh báo của thanh bên: đặt, sửa, tạm dừng, xoá và xem những lần đã báo. Máy chủ xét sau mỗi
 * phiên trên giá đóng cửa; ở đây không xét gì.
 *
 * Danh sách thuộc về một tài khoản, còn cookie là chung của mọi thẻ: biết người dùng đã đổi là bỏ ngay.
 */
import {
    createEffect,
    createMemo,
    createSignal,
    createUniqueId,
    For,
    Match,
    on,
    onCleanup,
    onMount,
    Show,
    Switch,
    type JSX,
} from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { localePath, type Locale } from '@core/i18n';
import { SYNC_EVENT } from '../../../account/announce';
import { reloadPage, signedInUserId } from '../../../account/boot';
import type { SyncEvent } from '../../../account/sync';
import { createToolsClient } from '../../../tools/client';
import type { AlertFire, AlertView } from '../../../tools/types';
import type { Workbench } from '../../formula/protocol';
import { alertErrorText, alertsT } from '../../i18n/alerts';
import { writeDate } from '../../i18n/dates';
import { dropForm, keptForm } from '../../tools/alerts';
import { AlertForm, type FormSubject } from './AlertForm';
import { AlertList, FireList } from './AlertList';
import type { AlertDraft } from './types';
import '../../styles/alerts.css';

export interface AlertsPanelProps {
    locale: Locale;
    signedIn: boolean;
    /** `n` tăng mỗi lần yêu cầu: đặt lại đúng cảnh báo vừa bỏ vẫn là yêu cầu mới. */
    draft: (AlertDraft & { n: number }) | null;
    /** Mã của biểu đồ đang chọn. */
    symbol: string;
    /**
     * Giá đóng cửa của phiên mới nhất, đơn vị của biểu đồ; `null` khi không ô nào đang vẽ mã này và khi
     * đang phát lại.
     */
    lastClose(symbol: string): number | null;
    loadHost(): Promise<Workbench>;
    /** Mở mã ở ô đang chọn. */
    openSymbol(symbol: string): void;
}

const UNDO_MS = 6000;
const TABS = ['list', 'fires'] as const;
type Tab = (typeof TABS)[number];

const without = <T,>(set: ReadonlySet<T>, item: T): ReadonlySet<T> =>
    new Set([...set].filter((each) => each !== item));

export function AlertsPanel(props: AlertsPanelProps): JSX.Element {
    const t = alertsT(props.locale);
    const id = createUniqueId();
    const tabId = (tab: Tab) => `${id}-${tab}`;
    const tools = createToolsClient();
    const owner = signedInUserId();
    let root!: HTMLElement;

    const [tab, setTab] = createSignal<Tab>('list');
    const [store, setStore] = createStore<{ list: AlertView[] | null }>({ list: null });
    const [fires, setFires] = createSignal<AlertFire[] | null>(null);
    const [failed, setFailed] = createSignal(false);
    /** `account`: trang của người cũ, phải tải lại. `session`: phiên đã hết, vẫn có thể là người này. */
    const [left, setLeft] = createSignal<'account' | 'session' | null>(null);
    const [form, setForm] = createSignal<FormSubject | null>(null);
    const [busy, setBusy] = createSignal<ReadonlySet<string>>(new Set());
    const [rowError, setRowError] = createSignal<{ id: string; text: string } | null>(null);

    // ── Biểu mẫu ───────────────────────────────────────────────────────────────────────────────

    /** Biểu mẫu vừa được yêu cầu, chờ người dùng quyết định về bản đang điền dở. */
    const [waiting, setWaiting] = createSignal<FormSubject | null>(null);
    let touched = false;
    const show = (next: FormSubject | null) => {
        dropForm();
        touched = false;
        setWaiting(null);
        setForm(next);
    };
    const ask = (next: FormSubject) => (touched ? setWaiting(next) : show(next));
    /** Biểu mẫu đang mở đã xong: tới lượt cái đang chờ, nếu có. */
    const finish = () => {
        const edited = form()?.alert?.alertId;
        show(waiting());
        if (form()) return;
        // Sửa ngay tại dòng thì tiêu điểm về nút sửa của dòng ấy, không về nút tạm dừng đứng trước nó.
        const row = [...root.querySelectorAll<HTMLElement>('[data-alert]')].find(
            (each) => each.dataset.alert === edited,
        );
        const find = (what: string) => row?.querySelector<HTMLElement>(what);
        (find('[data-edit]') ?? find('.alert-actions .btn') ?? root).focus();
    };

    // ── Ai đang xem ────────────────────────────────────────────────────────────────────────────

    const leave = (why: 'account' | 'session') => {
        // Lệnh xoá đang hẹn là của người cũ: không gửi thay ai.
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
        setPending(new Set<string>());
        setStore('list', null);
        setFires(null);
        setLeft(why);
        if (why === 'session') return;
        // Bản đang điền còn trong kho: khách vừa đăng nhập ở thẻ khác gặp lại nó sau khi tải lại.
        setWaiting(null);
        setForm(null);
    };
    /** Câu trả lời cho biết người dùng đã đổi hay đã hết phiên. */
    const isLeaving = (code: string): boolean => {
        const why = { ACCOUNT_MISMATCH: 'account', signIn: 'session' } as const;
        if (!(code in why)) return false;
        leave(why[code as keyof typeof why]);
        return true;
    };
    const onSync = (event: Event) => {
        if ((event as CustomEvent<SyncEvent>).detail.type === 'accountChanged') leave('account');
    };

    // ── Tải ────────────────────────────────────────────────────────────────────────────────────

    /** Lượt tải mới nhất; câu trả lời của lượt cũ hơn bị bỏ. */
    let asked = 0;
    let loading = false;
    const load = async () => {
        if (!props.signedIn || left() === 'account') return;
        const mine = ++asked;
        loading = true;
        setFailed(false);
        const res = await tools.alerts();
        if (mine !== asked || left() === 'account') return;
        loading = false;
        if (res.ok) {
            setLeft(null);
            // Giữ nguyên dòng đang hiện, và tiêu điểm trong nó.
            setStore('list', reconcile(res.data, { key: 'alertId' }));
        } else if (!isLeaving(res.code)) setFailed(true);
    };
    const [firesFailed, setFiresFailed] = createSignal(false);
    const loadFires = async () => {
        if (!props.signedIn || left() === 'account') return;
        setFiresFailed(false);
        const res = await tools.fires();
        if (left() === 'account') return;
        if (res.ok) setFires(res.data);
        else if (!isLeaving(res.code)) setFiresFailed(true);
    };
    const refresh = () => {
        void load();
        if (tab() === 'fires') void loadFires();
    };

    /** Câu trả lời của một lần sửa mới hơn mọi lượt tải đang bay. */
    const changed = (alert: AlertView) => {
        // Lưu được sau khi hết phiên: người dùng đã đăng nhập lại ở thẻ khác.
        if (left() === 'session') setLeft(null);
        const { list } = store;
        if (list) {
            const at = list.findIndex((each) => each.alertId === alert.alertId);
            if (at === -1) setStore('list', [alert, ...list]);
            else setStore('list', at, reconcile(alert));
        }
        if (loading || !list) void load();
    };

    // ── Xoá, có hoàn tác ───────────────────────────────────────────────────────────────────────

    const [pending, setPending] = createSignal<ReadonlySet<string>>(new Set());
    /** Đã gửi lệnh xoá: không hiện lại dù một lượt tải cũ còn thấy nó. */
    const [removed, setRemoved] = createSignal<ReadonlySet<string>>(new Set());
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const sending = new Set<Promise<void>>();

    const cancelDelete = (alertId: string) => {
        clearTimeout(timers.get(alertId));
        timers.delete(alertId);
        setPending((now) => without(now, alertId));
    };
    const sendDelete = (alertId: string): void => {
        const hadFocus = root.contains(document.activeElement);
        cancelDelete(alertId);
        setRemoved((now) => new Set(now).add(alertId));
        // Nút hoàn tác vừa mất cùng dòng của nó.
        if (hadFocus && !root.contains(document.activeElement)) root.focus();
        const job = tools.deleteAlert(alertId).then((res) => {
            sending.delete(job);
            if (res.ok || res.status === 404) return;
            setRemoved((now) => without(now, alertId));
            if (isLeaving(res.code)) return;
            setRowError({ id: alertId, text: alertErrorText(res, props.locale) });
            void load();
        });
        sending.add(job);
    };
    const sendDeletes = () => [...timers.keys()].forEach(sendDelete);
    const askDelete = ({ alertId }: AlertView) => {
        if (waiting()?.alert?.alertId === alertId) setWaiting(null);
        if (form()?.alert?.alertId === alertId) show(waiting());
        setRowError(null);
        setPending((now) => new Set(now).add(alertId));
        timers.set(
            alertId,
            setTimeout(() => sendDelete(alertId), UNDO_MS),
        );
    };

    const setState = async ({ alertId }: AlertView, state: 'ACTIVE' | 'PAUSED') => {
        setRowError(null);
        setBusy((now) => new Set(now).add(alertId));
        const res = await tools.updateAlert(alertId, { state });
        setBusy((now) => without(now, alertId));
        if (res.ok) return changed(res.data);
        if (isLeaving(res.code)) return;
        const gone = res.code === 'NOT_FOUND';
        setRowError({
            id: alertId,
            text: gone ? t('alerts.error.gone') : alertErrorText(res, props.locale),
        });
        if (!gone) void load();
    };

    // ── Vòng đời ───────────────────────────────────────────────────────────────────────────────

    createEffect(
        on(
            () => props.draft?.n,
            () => {
                const { draft } = props;
                if (left() === 'account') return;
                if (!form()) {
                    // Lần mở đầu: lấy lại bản đang điền dở, trừ khi nó chưa có gì để mất.
                    const kept = keptForm(owner);
                    if (kept && (!draft || kept.touched)) {
                        show({ draft: kept.draft, kept });
                        touched = kept.touched === true;
                    }
                }
                if (draft) ask({ draft });
            },
        ),
    );
    onMount(() => {
        void load();
        const onVisible = () => document.visibilityState === 'visible' && refresh();
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('pagehide', sendDeletes);
        window.addEventListener(SYNC_EVENT, onSync);
        onCleanup(() => {
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('pagehide', sendDeletes);
            window.removeEventListener(SYNC_EVENT, onSync);
            sendDeletes();
        });
    });

    // ── Hiện ───────────────────────────────────────────────────────────────────────────────────

    const alerts = () => store.list?.filter(({ alertId }) => !removed().has(alertId)) ?? null;
    const counts = () => {
        const now = alerts();
        const formulas = now?.filter(({ kind }) => kind === 'INDICATOR' || kind === 'FORMULA');
        return now && { count: now.length, formulas: formulas!.length };
    };
    /** Phiên mới nhất đã xét, nói một lần cho cả danh sách. */
    const checked = () =>
        alerts()
            ?.filter(({ state }) => state === 'ACTIVE')
            .map(({ checkedSession }) => checkedSession)
            .sort()
            .at(-1) ?? null;
    /**
     * Cảnh báo đang được sửa ngay tại dòng của nó; `null` thì biểu mẫu đứng đầu trang. Dòng đã mất (hết phiên,
     * xoá ở thẻ khác, sang thẻ kia) thì biểu mẫu lên đầu trang và ở đó: đặt lại vào dòng thì chỗ cũ,
     * dọn sau, gỡ mất nó.
     */
    const seat = createMemo<{ subject: FormSubject | null; row: string | null }>(
        (was) => {
            const subject = form();
            const edited = subject?.alert?.alertId;
            const moved = was.subject === subject && was.row === null;
            const shown = props.signedIn && left() === null && tab() === 'list' && !moved;
            const row = shown && alerts()?.some(({ alertId }) => alertId === edited);
            return { subject, row: row ? edited! : null };
        },
        { subject: null, row: null },
    );
    const inRow = () => seat().row;
    createEffect(
        on(seat, (now, was) => {
            // Chuyển chỗ trong trang làm mất tiêu điểm; người dùng đang ở nút khác thì để yên.
            const moved = was?.row && now.row === null && now.subject === was.subject;
            if (moved && document.activeElement === document.body)
                root.querySelector<HTMLElement>('.alert-form')?.focus();
        }),
    );
    const happened = () =>
        fires()?.flatMap((fire) => {
            const alert = alerts()?.find(({ alertId }) => alertId === fire.alertId);
            return alert ? [{ fire, alert }] : [];
        }) ?? null;
    const signInLink = (text: string) => (
        <a
            // Biểu mẫu còn mở sau khi hết phiên thì nút chính là nút lưu của nó.
            class={`btn ${left() === 'session' && form() ? 'btn-secondary' : 'btn-primary'}`}
            href={`${localePath(props.locale, '/account/sign-in')}?next=${encodeURIComponent(location.pathname + location.search)}`}
        >
            {text}
        </a>
    );
    const choose = (next: Tab) => {
        setTab(next);
        refresh();
    };
    const onTabKey = (event: KeyboardEvent) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        choose(tab() === 'list' ? 'fires' : 'list');
        document.getElementById(tabId(tab()))?.focus();
    };
    /** Đang tải, tải hỏng, rỗng, hoặc danh sách. */
    const Loaded = (own: {
        failed: boolean;
        count: number | undefined;
        empty: string;
        children: JSX.Element;
    }) => (
        <Switch fallback={<p class="alert-help">{t('alerts.loading')}</p>}>
            <Match when={own.count}>{own.children}</Match>
            <Match when={own.count === 0}>
                <Show when={own.empty}>
                    <p class="alerts-say">{own.empty}</p>
                </Show>
            </Match>
            <Match when={own.failed}>
                <p class="field-error" role="alert">
                    {t('alerts.loadFailed')}
                </p>
                <button type="button" class="btn btn-secondary" onClick={refresh}>
                    {t('alerts.retry')}
                </button>
            </Match>
        </Switch>
    );

    /**
     * Dựng một lần cho mỗi yêu cầu rồi đặt vào dòng hay đầu trang: dòng biến mất giữa chừng thì vẫn là biểu
     * mẫu ấy, cùng những gì đã điền.
     */
    const formView = createMemo(() => {
        const subject = form();
        return (
            subject && (
                <AlertForm
                    subject={subject}
                    locale={props.locale}
                    signedIn={props.signedIn}
                    owner={owner}
                    tools={tools}
                    lastClose={props.lastClose}
                    loadHost={props.loadHost}
                    counts={counts}
                    beforeSend={async () => {
                        sendDeletes();
                        await Promise.all(sending);
                    }}
                    onSaved={(alert) => {
                        changed(alert);
                        if (form() !== subject) return;
                        setTab('list');
                        finish();
                    }}
                    onRefused={(code) => {
                        if (isLeaving(code)) return;
                        setTab('list');
                        void load();
                    }}
                    onTouched={(now) => (touched = now)}
                    onClose={finish}
                    signedOut={left() === 'session'}
                    signInLink={signInLink}
                />
            )
        );
    });

    return (
        <section
            ref={(el) => (root = el)}
            class="alerts-panel"
            tabIndex={-1}
            aria-label={t('alerts.title')}
        >
            <Show when={!form() && !props.signedIn}>
                <p class="alerts-say">{t('alerts.guest')}</p>
                {signInLink(t('alerts.signIn'))}
            </Show>
            <Show when={left() === 'account'}>
                <p class="alert-warn" role="alert">
                    {t('alerts.accountChanged')}
                </p>
                <button type="button" class="btn btn-secondary" onClick={reloadPage}>
                    {t('alerts.reload')}
                </button>
            </Show>
            <Show when={left() === 'session' && !form()}>
                <p class="alert-warn" role="alert">
                    {t('alerts.error.SIGN_IN_REQUIRED')}
                </p>
                {signInLink(t('alerts.signIn'))}
            </Show>
            <Show when={waiting()} keyed>
                {(next) => {
                    const text = t('alerts.ask', { symbol: (next.draft ?? next.alert).symbol });
                    return (
                        <div class="alert-ask" role="group" aria-label={text}>
                            <p>{text}</p>
                            <button
                                // Sau khi biểu mẫu mở cùng lúc đã nhận tiêu điểm của nó.
                                ref={(el) => queueMicrotask(() => el.focus())}
                                type="button"
                                class="btn btn-secondary"
                                onClick={() => {
                                    setWaiting(null);
                                    root.querySelector<HTMLElement>('.alert-form')?.focus();
                                }}
                            >
                                {t('alerts.ask.keep')}
                            </button>
                            <button
                                type="button"
                                class="btn btn-secondary"
                                onClick={() => show(next)}
                            >
                                {t('alerts.ask.discard')}
                            </button>
                        </div>
                    );
                }}
            </Show>
            <Show when={inRow() === null}>{formView()}</Show>
            <Show when={props.signedIn && left() === null}>
                <Show when={!form()}>
                    <button
                        type="button"
                        class="btn btn-primary"
                        onClick={() =>
                            ask({ draft: { kind: 'PRICE', symbol: props.symbol, level: null } })
                        }
                    >
                        {t('alerts.newPrice', { symbol: props.symbol })}
                    </button>
                </Show>
                <div
                    class="tabs"
                    role="tablist"
                    aria-label={t('alerts.title')}
                    onKeyDown={onTabKey}
                >
                    <For each={TABS}>
                        {(each) => (
                            <button
                                type="button"
                                role="tab"
                                id={tabId(each)}
                                class="tab"
                                aria-selected={tab() === each}
                                aria-controls={`${id}-body`}
                                tabIndex={tab() === each ? 0 : -1}
                                onClick={() => choose(each)}
                            >
                                {t(`alerts.tab.${each}`)}
                            </button>
                        )}
                    </For>
                </div>
                <div
                    id={`${id}-body`}
                    class="alerts-body"
                    role="tabpanel"
                    aria-labelledby={tabId(tab())}
                >
                    <Show
                        when={tab() === 'list'}
                        fallback={
                            <Loaded
                                failed={failed() || firesFailed()}
                                count={happened()?.length}
                                empty={t('alerts.noFires')}
                            >
                                <FireList
                                    locale={props.locale}
                                    fires={happened()!}
                                    openSymbol={props.openSymbol}
                                />
                            </Loaded>
                        }
                    >
                        <Loaded
                            failed={failed()}
                            count={alerts()?.length}
                            // Câu này chỉ vào nút ở trên; đang có biểu mẫu thì không còn nút ấy.
                            empty={form() ? '' : t('alerts.empty')}
                        >
                            <p class="alert-help">
                                {t('alerts.quota', counts()!)}{' '}
                                {checked() &&
                                    t('alerts.checked', {
                                        session: writeDate(checked()!, props.locale),
                                    })}
                            </p>
                            <AlertList
                                locale={props.locale}
                                said={checked()}
                                editor={(alertId) => inRow() === alertId && formView()}
                                alerts={alerts()!}
                                isPending={(alertId) => pending().has(alertId)}
                                isBusy={(alertId) => busy().has(alertId)}
                                errorOf={(alertId) =>
                                    rowError()?.id === alertId ? rowError()!.text : null
                                }
                                onState={(alert, state) => void setState(alert, state)}
                                onEdit={(alert) => {
                                    setRowError(null);
                                    ask({ alert: { ...alert } });
                                }}
                                onDelete={askDelete}
                                onUndo={({ alertId }) => cancelDelete(alertId)}
                                openSymbol={props.openSymbol}
                            />
                        </Loaded>
                    </Show>
                </div>
            </Show>
            {/* Có biểu mẫu thì câu này ở trong nó, cạnh nút lưu. */}
            <Show when={!form()}>
                <p class="alerts-note">{t('alerts.note')}</p>
            </Show>
        </section>
    );
}
