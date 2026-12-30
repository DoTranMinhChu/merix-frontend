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
    onMount,
    Show,
    type JSX,
} from 'solid-js';
import { localePath, type Locale } from '@core/i18n';
import { signedInUserId } from '../../../account/boot';
import {
    myIndicators,
    publishNew,
    publishVersion,
    updateIndicator,
    type LibResult,
} from '../../../library/client';
import { hasHidden, nextVersion, slugError } from '../../../library/text';
import {
    CATEGORIES,
    type OwnIndicator,
    type Published,
    type PublishVersion,
} from '../../../library/types';
import { publishTarget, type EditorBuffer } from '../../editor/session';
import { terminalT } from '../../i18n';
import { editorT, editorVi, type EditorKey, type EditorT } from '../../i18n/editor';
import { foldVi } from '../../i18n/fold';
import { Icon } from '../icons';

export interface PublishDialogProps {
    locale: Locale;
    buffer: EditorBuffer;
    /** Vì sao công thức đang có chưa đăng được. */
    blocked: 'checking' | 'errors' | 'foreign' | null;
    onPublished(published: Published, name: string): void;
    onClose(): void;
}

const BLOCKED = {
    checking: 'publish.checking',
    errors: 'publish.error.SOURCE_INVALID',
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

type Field = 'name' | 'slug' | 'description' | 'version' | 'notes';
interface Refusal {
    readonly code: string;
    /** `mine`: việc với một bài đã đăng. */
    readonly at: Field | 'form' | 'mine';
}
/** Ô mà mã lỗi của máy chủ nói tới. */
const fieldOf = (code: string): Refusal['at'] =>
    code.startsWith('SLUG_') ? 'slug' : code.startsWith('VERSION_') ? 'version' : 'form';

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
    const [busy, setBusy] = createSignal(false);
    const [done, setDone] = createSignal<Published | null>(null);

    const loadMine = async () => {
        setMineFailed(false);
        const res = await myIndicators();
        if (res.ok) setMine(res.data);
        else setMineFailed(true);
        return res.ok ? res.data : [];
    };
    const signedIn = signedInUserId() !== null;
    if (signedIn) onMount(() => void loadMine());

    /** `null`: chưa biết, vì danh sách bài đã đăng chưa tới. */
    const target = createMemo(() =>
        props.buffer.published
            ? mine() && publishTarget(props.buffer, mine()!)
            : { kind: 'new' as const },
    );
    const ownCard = () => {
        const now = target();
        return now?.kind === 'version'
            ? mine()!.find(({ card }) => card.indicatorId === now.indicatorId)!.card
            : null;
    };
    const slug = () => typedSlug() ?? slugFrom(text().name);
    const version = () =>
        typedVersion() ?? (ownCard() ? nextVersion(ownCard()!.latestVersion) : '1.0.0');
    const ready = () => props.blocked === null && target() !== null;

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
        return hasHidden(props.buffer.source, true) ? { code: 'TEXT_INVALID', at: 'form' } : null;
    };

    /** Mọi yêu cầu đăng đi qua đây. */
    const send = (): Promise<LibResult<Published>> => {
        const { source, derivedFrom } = props.buffer;
        // Backend từ chối trường lạ và chưa biết `visibility`; kế hoạch 4a thêm nó ở đúng chỗ này.
        const body = {
            version: version(),
            notes: text().notes,
            source,
            derivedFromVersionId: derivedFrom?.versionId ?? null,
        } satisfies Omit<PublishVersion, 'visibility'> as PublishVersion;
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

    /** Lần gửi mà câu trả lời bị mất: máy chủ có thể đã đăng xong. */
    let lost = '';
    const publish = async (event: Event) => {
        event.preventDefault();
        if (busy() || done() || !ready()) return;
        const wrong = check();
        setRefusal(wrong);
        if (wrong) return void document.getElementById(`${id}-${wrong.at}`)?.focus();

        setBusy(true);
        const name = ownCard()?.name ?? text().name.trim();
        const [sentSlug, sentVersion] = [ownCard()?.slug ?? slug(), version()];
        const sent = `${sentSlug}@${sentVersion}`;
        const res = await send();
        let published = res.ok ? res.data : null;
        if (!res.ok && lost === sent && ['SLUG_TAKEN', 'VERSION_NOT_NEWER'].includes(res.code)) {
            const card = (await loadMine()).find(({ card }) => card.slug === sentSlug)?.card;
            if (card?.latestVersion === sentVersion)
                published = {
                    indicatorId: card.indicatorId,
                    versionId: card.latestVersionId,
                    slug: sentSlug,
                    version: sentVersion,
                };
        }
        setBusy(false);
        if (published) {
            setDone(published);
            props.onPublished(published, name);
            void loadMine();
        } else if (!res.ok) {
            if (res.code === 'NETWORK') lost = sent;
            setRefusal({ code: res.code, at: fieldOf(res.code) });
        }
    };

    const setListed = async (own: OwnIndicator) => {
        if (busy()) return;
        setBusy(true);
        setRefusal(null);
        const listed = own.state !== 'LISTED';
        const res = await updateIndicator(own.card.indicatorId, { listed });
        setBusy(false);
        if (!res.ok) return void setRefusal({ code: res.code, at: 'mine' });
        setMine((all) =>
            all!.map((each) => (each.card.indicatorId === own.card.indicatorId ? res.data : each)),
        );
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
    const alert = (shown: (at: Refusal['at']) => boolean) => (
        <Show when={refusal() && shown(refusal()!.at) && refusal()}>
            {(now) => (
                <>
                    <p class="field-error" role="alert">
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
                class="props-text-button primary"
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
                            class="props-text-button"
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
                                        <span class="editor-note">{own().card.latestVersion}</span>
                                        <Show when={own().state !== 'LISTED'}>
                                            <span class="editor-note">
                                                {t(
                                                    own().state === 'REMOVED'
                                                        ? 'publish.removed'
                                                        : 'publish.unlisted',
                                                )}
                                            </span>
                                        </Show>
                                        <Show when={own().state !== 'REMOVED'}>
                                            <button
                                                type="button"
                                                class="props-text-button"
                                                aria-label={`${action()} ${own().card.name}`}
                                                aria-disabled={busy()}
                                                onClick={() => void setListed(own())}
                                            >
                                                {action()}
                                            </button>
                                        </Show>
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
