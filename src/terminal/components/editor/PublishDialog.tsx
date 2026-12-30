/**
 * Đăng công thức đang soạn thành chỉ báo mới, hay thành phiên bản kế tiếp của chỉ báo đã đăng từ đúng
 * nháp này; kèm danh sách bài đã đăng. Nằm trong trình soạn, không phải hộp thoại.
 */
import {
    createMemo,
    createSignal,
    createUniqueId,
    For,
    Index,
    onCleanup,
    onMount,
    Show,
    type JSX,
} from 'solid-js';
import { tokenize, TokenKind } from '@merix/formula';
import { localePath, type Locale } from '@core/i18n';
import { formatDateTime } from '@core/i18n/format';
import { signedInUserId } from '../../../account/boot';
import {
    myIndicators,
    ownSource,
    publishNew,
    publishVersion,
    updateIndicator,
    versionsOf,
    type LibResult,
} from '../../../library/client';
import { hasHidden, nextVersion, slugError } from '../../../library/text';
import {
    CATEGORIES,
    type OwnIndicator,
    type Published,
    type PublishVersion,
    type Visibility,
} from '../../../library/types';
import { ownBuffer, publishTarget, type EditorBuffer, type LostTry } from '../../editor/session';
import { terminalT } from '../../i18n';
import { editorT, editorVi, type EditorKey, type EditorT } from '../../i18n/editor';
import { foldVi } from '../../i18n/fold';
import { Icon } from '../icons';
import { LevelChoice, type Exposed } from './LevelChoice';

export interface PublishDialogProps {
    locale: Locale;
    buffer: EditorBuffer;
    /** Vì sao công thức đang có chưa đăng được. */
    blocked: 'checking' | 'errors' | 'foreign' | null;
    /** Tên người khác vẫn thấy khi ẩn công thức; thứ chưa biết thì để trống. */
    exposed: Exposed;
    /** `sent`: bản đã gửi; tới lúc có câu trả lời thì bản đang mở có thể đã khác. */
    onPublished(published: Published, name: string, sent: EditorBuffer): void;
    /** Ghi vào `buffer.lost`, để đóng form hay tải lại trang vẫn nhớ. */
    onLost(lost: LostTry | null): void;
    /** Ghi vào `buffer.level`, cùng lý do: form che ô mã nên phải đóng nó mới sửa được công thức. */
    onLevel(level: Visibility | null): void;
    /** Mở mã ẩn của mình thay cho bản đang soạn. */
    onOpen(next: EditorBuffer): void;
    onClose(): void;
}

/** Lần đăng chưa rõ kết quả của chính bản này. */
const lostOf = ({ lost, draftId }: EditorBuffer) => (lost?.draftId === draftId ? lost : null);

/** Đang chờ câu trả lời của một lần đăng. Ở ngoài form: đóng mở bảng cũng không được gửi lần hai. */
const [sending, setSending] = createSignal(false);
export { sending };

const OUTCOME_UNKNOWN = 'OUTCOME_UNKNOWN';
/** Hai mã 5xx là từ chối chắc chắn: chưa có gì được ghi. */
const isLost = (status: number, code: string) =>
    (status === 0 || status >= 500) && !['COMPILER_UNAVAILABLE', 'SESSION_UNKNOWN'].includes(code);

const BLOCKED = {
    checking: 'publish.checking',
    errors: 'publish.fixFirst',
    foreign: 'publish.error.FOREIGN_UNSUPPORTED',
} as const satisfies Record<string, EditorKey>;

/** Mã lạ, hay mã chưa có câu riêng: nói chung kèm mã. */
export function libraryErrorText(code: string, t: EditorT): string {
    const key = `publish.error.${code}`;
    return key in editorVi ? t(key as EditorKey, { code }) : t('publish.error.UNKNOWN', { code });
}

const NUMBER = '(?:0|[1-9]\\d{0,3})';
const VERSION = new RegExp(`^${NUMBER}\\.${NUMBER}\\.${NUMBER}$`);
/** Giới hạn của backend, theo điểm mã. */
const MAX = { name: 60, description: 2000, notes: 500 } as const;

/** Tên viết theo luật của mã định danh; `''` khi tên không có chữ nào dùng được. */
const slugFrom = (name: string) =>
    foldVi(name)
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 40)
        .replace(/^_+|_+$/g, '');

type Field = 'name' | 'slug' | 'description' | 'version' | 'notes' | 'level';
interface Refusal {
    readonly code: string;
    readonly position?: { readonly line: number; readonly column: number };
    /** `mine`: việc với một bài đã đăng. */
    readonly at: Field | 'form' | 'mine';
}
/** Ô mà mã lỗi của máy chủ nói tới. */
const fieldOf = (code: string): Refusal['at'] =>
    (/^(NAME|SLUG|DESCRIPTION|VERSION|NOTES)_/.exec(code)?.[1]!.toLowerCase() as Field) ?? 'form';

/** `extend` chép cả thân của chỉ báo gốc vào công thức. */
const extendsOther = (source: string) =>
    tokenize(source).tokens.some(
        ({ kind, value }) => kind === TokenKind.Keyword && value === 'extend',
    );

const findOwn = (list: readonly OwnIndicator[], slug: string, version: string) =>
    list.find(({ card }) => card.slug === slug && card.latestVersion === version)?.card;

export function PublishDialog(props: PublishDialogProps): JSX.Element {
    const t = editorT(props.locale);
    const tt = terminalT(props.locale);
    const id = createUniqueId();

    const [text, setText] = createSignal({ name: props.buffer.name, description: '', notes: '' });
    const [category, setCategory] = createSignal<string>('OTHER');
    /** `null`: còn theo tên, hay theo phiên bản đang có. */
    const [typedSlug, setTypedSlug] = createSignal<string | null>(null);
    const [typedVersion, setTypedVersion] = createSignal<string | null>(null);
    const [mine, setMine] = createSignal<readonly OwnIndicator[] | null>(null);
    const [mineFailed, setMineFailed] = createSignal(false);
    const [refusal, setRefusal] = createSignal<Refusal | null>(null);
    const [listing, setListing] = createSignal(false);
    const busy = () => sending() || listing();
    const [done, setDone] = createSignal<Published | null>(null);

    /**
     * Lần đăng chưa rõ kết quả của chính bản này mà có trong danh sách: đã đăng xong. `wanted`: mức
     * người viết đang muốn.
     */
    const recover = (
        list: readonly OwnIndicator[],
        sent: EditorBuffer,
        wanted: Visibility | null,
    ): boolean => {
        const lost = lostOf(sent);
        if (!lost) return false;
        const card = findOwn(list, lost.slug, lost.version);
        if (!card) return false;
        const published = {
            indicatorId: card.indicatorId,
            versionId: card.latestVersionId,
            slug: lost.slug,
            version: lost.version,
        };
        const same = sent.source === lost.source && card.visibility === wanted;
        props.onPublished(published, card.name, sent);
        // Đã sửa tiếp hay đổi mức từ đó thì thứ vừa sửa chưa đăng: form ở lại, cho phiên bản kế tiếp,
        // vẫn ở mức đã chọn chứ không theo bản vừa thấy.
        if (same) setDone(published);
        else props.onLevel(wanted);
        return true;
    };
    const loadMine = async () => {
        setMineFailed(false);
        const res = await myIndicators();
        if (!res.ok) return void setMineFailed(true);
        setMine(res.data);
        if (!sending()) recover(res.data, props.buffer, wanted());
        return res.data;
    };
    const signedIn = signedInUserId() !== null;
    if (signedIn) onMount(() => void loadMine());

    /** `null`: chưa biết, vì danh sách bài đã đăng chưa tới. */
    const target = createMemo(() =>
        props.buffer.published
            ? mine() && publishTarget(props.buffer, mine()!)
            : { kind: 'new' as const },
    );
    const ownIndicator = () => {
        const now = target();
        return now?.kind === 'version'
            ? mine()!.find(({ card }) => card.indicatorId === now.indicatorId)!
            : null;
    };
    const ownCard = () => ownIndicator()?.card ?? null;
    const slug = () => typedSlug() ?? slugFrom(text().name);
    const version = () =>
        typedVersion() ?? (ownCard() ? nextVersion(ownCard()!.latestVersion) : '1.0.0');
    /** Vì sao không ẩn được. Nguồn gốc của bài đã đăng thì máy chủ nhớ. */
    const locked = createMemo(() => {
        const own = ownIndicator();
        const fork = own ? own.derivedFromVersionId !== null : props.buffer.derivedFrom !== null;
        if (fork) return t('publish.levelFork');
        return extendsOther(props.buffer.source) ? t('publish.error.FORK_MUST_STAY_OPEN') : null;
    });
    const wanted = (): Visibility | null =>
        props.buffer.level ?? lostOf(props.buffer)?.visibility ?? ownCard()?.visibility ?? null;
    /** `null`: phải tự chọn. */
    const level = (): Visibility | null => {
        if (locked() === null) return wanted();
        // Đang ẩn mà nay chỉ đăng mở được: không tự mở thay người viết.
        return wanted() === 'PROTECTED' ? null : 'OPEN';
    };
    // Phải biết đang có gì thì về sau mới nhận ra được lần đăng mất câu trả lời.
    const ready = () => props.blocked === null && mine() !== null;

    const badText = (field: keyof typeof MAX) => {
        const value = text()[field];
        return (
            (field === 'name' && value.trim() === '') ||
            [...value].length > MAX[field] ||
            hasHidden(value, field !== 'name')
        );
    };
    const check = (): Refusal | null => {
        if (ownCard() === null) {
            if (badText('name')) return { code: 'TEXT_INVALID', at: 'name' };
            const code = slugError(slug());
            if (code) return { code, at: 'slug' };
            if (badText('description')) return { code: 'TEXT_INVALID', at: 'description' };
        }
        if (!VERSION.test(version())) return { code: 'VERSION_INVALID', at: 'version' };
        if (badText('notes')) return { code: 'TEXT_INVALID', at: 'notes' };
        if (level() === null) return { code: 'VISIBILITY_INVALID', at: 'level' };
        return hasHidden(props.buffer.source, true) ? { code: 'TEXT_INVALID', at: 'form' } : null;
    };

    /** Mọi yêu cầu đăng đi qua đây. */
    const send = (): Promise<LibResult<Published>> => {
        const { source, derivedFrom } = props.buffer;
        const body: PublishVersion = {
            version: version(),
            notes: text().notes,
            source,
            derivedFromVersionId: derivedFrom?.versionId ?? null,
            visibility: level()!,
        };
        const card = ownCard();
        if (card) return publishVersion(card.indicatorId, body);
        const { name, description } = text();
        return publishNew({
            ...body,
            slug: slug(),
            name: name.trim(),
            description,
            category: category(),
        });
    };

    const publish = async (event: Event) => {
        event.preventDefault();
        if (busy() || done() || !ready()) return;
        const wrong = check();
        setRefusal(wrong);
        if (wrong) return void document.getElementById(`${id}-${wrong.at}`)?.focus();

        setSending(true);
        const sent = props.buffer;
        const name = ownCard()?.name ?? text().name.trim();
        const { source, draftId } = sent;
        const visibility = level()!;
        const now = { slug: ownCard()?.slug ?? slug(), version: version() };
        const earlier = lostOf(sent);
        // Gửi lại đúng số ấy sau khi sửa: nhớ mã của lần đầu, kẻo báo nhầm là bản sửa đã đăng.
        const again = earlier?.slug === now.slug && earlier.version === now.version;
        const request = send();
        // Ghi trước khi có câu trả lời: tải lại trang giữa chừng cũng là mất nó. Có sẵn từ trước khi
        // gửi thì không phải do lần gửi này.
        if (again) props.onLost({ ...earlier, visibility });
        else if (!findOwn(mine()!, now.slug, now.version))
            props.onLost({ ...now, source, draftId, visibility });
        const res = await request;
        if (res.ok) {
            setSending(false);
            props.onPublished(res.data, name, sent);
            setDone(res.data);
            return void loadMine();
        }
        let code = isLost(res.status, res.code) ? OUTCOME_UNKNOWN : res.code;
        if (code !== OUTCOME_UNKNOWN) {
            if (!again) props.onLost(sent.lost);
            if (earlier && ['SLUG_TAKEN', 'VERSION_NOT_NEWER'].includes(code)) {
                const list = await loadMine();
                if (!list) code = OUTCOME_UNKNOWN;
                else if (recover(list, sent, visibility)) code = 'VERSION_NOT_NEWER';
            }
        }
        setSending(false);
        if (!done()) setRefusal({ code, at: fieldOf(code), position: res.position });
    };

    const setListed = async (own: OwnIndicator) => {
        if (busy()) return;
        setListing(true);
        setRefusal(null);
        const listed = own.state !== 'LISTED';
        const res = await updateIndicator(own.card.indicatorId, { listed });
        setListing(false);
        if (!res.ok) return void setRefusal({ code: res.code, at: 'mine' });
        setMine((all) =>
            all!.map((each) => (each.card.indicatorId === own.card.indicatorId ? res.data : each)),
        );
    };

    let closed = false;
    onCleanup(() => (closed = true));
    const openOwn = async (own: OwnIndicator, versionId: number) => {
        if (busy()) return;
        setListing(true);
        setRefusal(null);
        const res = await ownSource(versionId);
        setListing(false);
        if (closed) return;
        if (res.ok) props.onOpen(ownBuffer(own, res.data.source));
        else setRefusal({ code: res.code, at: 'mine' });
    };
    /** Các bản ẩn trước bản mới nhất, của bài vừa hỏi. */
    const [older, setOlder] = createSignal<{
        readonly indicatorId: number;
        readonly versions: readonly { readonly versionId: number; readonly version: string }[];
    } | null>(null);
    const showOlder = async ({ card }: OwnIndicator) => {
        if (busy()) return;
        setListing(true);
        setRefusal(null);
        const res = await versionsOf(card.slug);
        setListing(false);
        if (!res.ok) return void setRefusal({ code: res.code, at: 'mine' });
        setOlder({
            indicatorId: card.indicatorId,
            versions: res.data.filter(
                ({ versionId, visibility }) =>
                    visibility === 'PROTECTED' && versionId !== card.latestVersionId,
            ),
        });
    };

    const signIn = () => {
        const back = encodeURIComponent(location.pathname + location.search);
        return (
            <a
                class="editor-link"
                href={`${localePath(props.locale, '/account/sign-in')}?next=${back}`}
            >
                {t('publish.signIn')}
            </a>
        );
    };
    const levelName = ({ card }: OwnIndicator) =>
        card.visibility === 'OPEN' ? t('library.open') : tt('indicator.user.hidden');
    const alert = (shown: (at: Refusal['at']) => boolean) => (
        <Show when={refusal() && shown(refusal()!.at) && refusal()}>
            {(now) => (
                <>
                    <p class="field-error" role="alert">
                        <Show when={now().position}>
                            {(at) => `${t('editor.errorAt', { ...at() })}: `}
                        </Show>
                        {libraryErrorText(now().code, t)}
                    </p>
                    {now().code === 'UNAUTHORIZED' && signIn()}
                </>
            )}
        </Show>
    );
    // Viết từng thuộc tính: `{...}` trên một phần tử kéo thêm 1,5 kB của Solid vào lần tải đầu của `/chart`.
    const fieldId = (field: Field | 'category') => `${id}-${field}`;
    const isWrong = (field: Field) => refusal()?.at === field;
    const Labelled = (own: { field: Field | 'category'; label: string; children: JSX.Element }) => (
        <div class="props-field">
            <label class="props-label" for={fieldId(own.field)}>
                {own.label}
            </label>
            {own.children}
        </div>
    );

    const form = () => (
        <form class="editor-form" noValidate onSubmit={(event) => void publish(event)}>
            <Show
                when={ownCard()}
                fallback={
                    <Show when={target()}>
                        <Labelled field="name" label={t('publish.name')}>
                            <input
                                id={fieldId('name')}
                                aria-invalid={isWrong('name')}
                                type="text"
                                maxLength={MAX.name * 2}
                                value={text().name}
                                onInput={(event) =>
                                    setText({ ...text(), name: event.currentTarget.value })
                                }
                            />
                        </Labelled>
                        <Labelled field="slug" label={t('publish.slug')}>
                            <input
                                id={fieldId('slug')}
                                aria-invalid={isWrong('slug')}
                                type="text"
                                autocapitalize="off"
                                autocomplete="off"
                                spellcheck={false}
                                value={slug()}
                                onInput={(event) => setTypedSlug(event.currentTarget.value)}
                            />
                        </Labelled>
                        <Labelled field="description" label={t('publish.description')}>
                            <textarea
                                id={fieldId('description')}
                                aria-invalid={isWrong('description')}
                                rows={3}
                                value={text().description}
                                onInput={(event) =>
                                    setText({ ...text(), description: event.currentTarget.value })
                                }
                            />
                        </Labelled>
                        <Labelled field="category" label={t('publish.category')}>
                            <select
                                class="sel"
                                id={fieldId('category')}
                                value={category()}
                                onChange={(event) => setCategory(event.currentTarget.value)}
                            >
                                <For each={CATEGORIES}>
                                    {(each) => (
                                        <option value={each}>
                                            {t(`publish.category.${each}`)}
                                        </option>
                                    )}
                                </For>
                            </select>
                        </Labelled>
                    </Show>
                }
            >
                {(card) => (
                    <p class="editor-note">
                        {t('publish.nextVersion', {
                            name: card().name,
                            version: card().latestVersion,
                        })}
                    </p>
                )}
            </Show>
            <Labelled field="version" label={t('publish.version')}>
                <input
                    id={fieldId('version')}
                    aria-invalid={isWrong('version')}
                    type="text"
                    autocomplete="off"
                    value={version()}
                    onInput={(event) => setTypedVersion(event.currentTarget.value)}
                />
            </Labelled>
            <Labelled field="notes" label={t('publish.notes')}>
                <textarea
                    id={fieldId('notes')}
                    aria-invalid={isWrong('notes')}
                    rows={2}
                    value={text().notes}
                    onInput={(event) => setText({ ...text(), notes: event.currentTarget.value })}
                />
            </Labelled>
            <LevelChoice
                id={fieldId('level')}
                level={level()}
                locked={locked()}
                wrong={isWrong('level')}
                source={props.buffer.source}
                exposed={props.exposed}
                openVersion={ownCard()?.visibility === 'OPEN' ? ownCard()!.latestVersion : null}
                onChange={(level) => props.onLevel(level)}
                t={t}
                tt={tt}
            />
            <Show when={props.blocked}>
                {(why) => (
                    <p class="editor-note" role="status">
                        {t(BLOCKED[why()])}
                    </p>
                )}
            </Show>
            {alert((at) => at !== 'mine')}
            <button
                type="submit"
                class="btn btn-primary"
                disabled={!ready()}
                aria-disabled={busy()}
            >
                {t(busy() ? 'publish.sending' : 'publish.send')}
            </button>
        </form>
    );

    return (
        <section class="editor-publish" aria-label={t('publish.open')}>
            <header class="editor-row">
                <h3>{t('publish.open')}</h3>
                <button
                    type="button"
                    class="props-icon"
                    title={tt('settings.close')}
                    aria-label={tt('settings.close')}
                    disabled={sending()}
                    onClick={() => props.onClose()}
                >
                    <Icon name="close" />
                </button>
            </header>
            <p class="editor-note warn">{t('publish.disclosure')}</p>
            <Show when={props.buffer.derivedFrom}>
                {(from) => <p class="editor-note">{t('editor.basedOn', { ...from() })}</p>}
            </Show>
            <Show when={signedIn} fallback={signIn()}>
                <Show when={done()} fallback={form()}>
                    {(published) => (
                        <p class="editor-note" role="status">
                            {t('publish.done', { ...published() })}{' '}
                            <a
                                class="editor-link"
                                href={localePath(props.locale, `/indicator/${published().slug}`)}
                            >
                                {t('library.page')}
                            </a>
                        </p>
                    )}
                </Show>
                <Show when={mineFailed()}>
                    <div class="editor-row">
                        <p class="editor-note">{t('publish.mineFailed')}</p>
                        <button
                            type="button"
                            class="btn btn-secondary"
                            onClick={() => void loadMine()}
                        >
                            {tt('legend.retry')}
                        </button>
                    </div>
                </Show>
                <Show when={mine() === null && !mineFailed()}>
                    <p class="editor-note">{t('publish.mineLoading')}</p>
                </Show>
                <Show when={mine()?.length}>
                    <h4>{t('publish.mine')}</h4>
                    {alert((at) => at === 'mine')}
                    <ul class="editor-mine">
                        <Index each={mine()!}>
                            {(own) => {
                                const action = () =>
                                    t(
                                        own().state === 'LISTED'
                                            ? 'publish.unlist'
                                            : 'publish.relist',
                                    );
                                return (
                                    <li>
                                        <Show
                                            when={own().state !== 'REMOVED'}
                                            fallback={<bdi>{own().card.name}</bdi>}
                                        >
                                            <a
                                                class="editor-link"
                                                href={localePath(
                                                    props.locale,
                                                    `/indicator/${own().card.slug}`,
                                                )}
                                            >
                                                <bdi>{own().card.name}</bdi>
                                            </a>
                                        </Show>
                                        <span class="editor-note">
                                            {own().card.latestVersion} · {levelName(own())}
                                        </span>
                                        <Show when={own().state !== 'LISTED'}>
                                            <span class="editor-note">
                                                {t(
                                                    own().state === 'REMOVED'
                                                        ? 'publish.removed'
                                                        : 'publish.unlisted',
                                                )}
                                            </span>
                                        </Show>
                                        <Show when={own().card.visibility === 'PROTECTED'}>
                                            <button
                                                type="button"
                                                class="btn btn-secondary"
                                                aria-label={`${t('publish.ownSource')} ${own().card.name}`}
                                                aria-disabled={busy()}
                                                onClick={() =>
                                                    void openOwn(own(), own().card.latestVersionId)
                                                }
                                            >
                                                {t('publish.ownSource')}
                                            </button>
                                        </Show>
                                        <Show when={own().state !== 'REMOVED'}>
                                            <button
                                                type="button"
                                                class="btn btn-secondary"
                                                aria-label={`${t('publish.older')} ${own().card.name}`}
                                                aria-disabled={busy()}
                                                onClick={() => void showOlder(own())}
                                            >
                                                {t('publish.older')}
                                            </button>
                                            <button
                                                type="button"
                                                class="btn btn-secondary"
                                                aria-label={`${action()} ${own().card.name}`}
                                                aria-disabled={busy()}
                                                onClick={() => void setListed(own())}
                                            >
                                                {action()}
                                            </button>
                                        </Show>
                                        <Show
                                            when={
                                                older()?.indicatorId === own().card.indicatorId &&
                                                older()
                                            }
                                        >
                                            {(now) => (
                                                <p class="editor-note" role="status">
                                                    <For
                                                        each={now().versions}
                                                        fallback={t('publish.noOlder')}
                                                    >
                                                        {({ versionId, version }) => (
                                                            <button
                                                                type="button"
                                                                class="btn btn-secondary"
                                                                aria-label={`${t('publish.ownSource')} ${own().card.name} ${version}`}
                                                                aria-disabled={busy()}
                                                                onClick={() =>
                                                                    void openOwn(own(), versionId)
                                                                }
                                                            >
                                                                {t('publish.ownSource')} {version}
                                                            </button>
                                                        )}
                                                    </For>
                                                </p>
                                            )}
                                        </Show>
                                        <For each={own().sourceReads}>
                                            {({ version, at, reason }) => (
                                                <p class="editor-note">
                                                    {t('publish.sourceRead', {
                                                        version,
                                                        at: formatDateTime(props.locale, at) ?? at,
                                                        reason,
                                                    })}
                                                </p>
                                            )}
                                        </For>
                                    </li>
                                );
                            }}
                        </Index>
                    </ul>
                </Show>
            </Show>
        </section>
    );
}
