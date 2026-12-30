/**
 * Thẻ "Thư viện" của trình duyệt chỉ báo: chỉ báo người khác đã đăng, nhiều người dùng nhất trước.
 * Chỉ gọi mạng khi thẻ đang mở. Thêm từ đây là ghim đúng phiên bản đang thấy.
 */
import { batch, createEffect, createMemo, createSignal, on, onCleanup, Show } from 'solid-js';
import { localePath } from '@core/i18n';
import { recordUse, searchLibrary } from '../../../library/client';
import type { IndicatorCard } from '../../../library/types';
import { editorT } from '../../i18n/editor';
import { formatNumber } from '../../i18n/numbers';
import type { DefId } from '../../indicators/user';
import { Icon } from '../icons';
import type { UserRow, UserTab, UserTabDeps } from './MineTab';

const WAIT = 300;
/** Trần của `q` ở máy chủ, tính theo điểm mã. */
const MAX_QUERY = 80;

export function createLibraryTab(deps: UserTabDeps): UserTab {
    const et = editorT(deps.locale);
    const [cards, setCards] = createSignal<readonly IndicatorCard[]>([]);
    const [cursor, setCursor] = createSignal<string | null>(null);
    const [state, setState] = createSignal<'idle' | 'loading' | 'failed'>('idle');
    const wanted = createMemo(() =>
        Array.from(deps.query().normalize('NFC').trim()).slice(0, MAX_QUERY).join(''),
    );
    const tooShort = () => Array.from(wanted()).length === 1;

    // Câu trả lời tới sau khi chữ đã đổi, thẻ đã rời hay trình duyệt đã đóng thì bỏ.
    let turn = 0;
    /** Trang đầu, hoặc trang sau `cursor`; gọi lại sau khi hỏng là xin đúng trang ấy. */
    const load = async () => {
        const mine = ++turn;
        deps.holdFocus(() => setState('loading'));
        const res = await searchLibrary({ q: wanted(), after: cursor() ?? '' });
        if (mine !== turn) return;
        deps.holdFocus(() =>
            batch(() => {
                setState(res.ok ? 'idle' : 'failed');
                if (!res.ok) return;
                const have = new Set(cards().map((card) => card.indicatorId));
                setCards([...cards(), ...res.data.items.filter((c) => !have.has(c.indicatorId))]);
                setCursor(res.data.nextCursor);
            }),
        );
    };
    createEffect(
        on([deps.active, wanted], ([active, q]) => {
            turn += 1;
            // Bỏ ngay kết quả của chữ cũ: Enter trong lúc chờ không thêm nhầm.
            setCards([]);
            setCursor(null);
            setState('idle');
            if (!active || tooShort()) return;
            if (q === '') return void load();
            setState('loading');
            const timer = setTimeout(() => void load(), WAIT);
            onCleanup(() => clearTimeout(timer));
        }),
    );
    onCleanup(() => (turn += 1));

    const empty = () => {
        if (tooShort()) return et('library.tooShort');
        if (state() === 'failed') return '';
        return et(state() === 'loading' ? 'library.loading' : 'library.empty');
    };

    const rowOf = (card: IndicatorCard): UserRow => {
        const defId: DefId = `lib:${card.latestVersionId}`;
        const open = card.visibility === 'OPEN';
        const users =
            card.useCount === 1
                ? et('library.oneUser')
                : et('library.users', { count: formatNumber(card.useCount, deps.locale) });
        return {
            id: defId,
            label: card.name,
            user: {
                add: () => {
                    if (deps.add(defId, card.name)) recordUse(card.latestVersionId);
                },
                body: () => (
                    <span class="user-row">
                        <bdi class="search-label">{card.name}</bdi>
                        <span class="search-mark">{deps.mark(defId)}</span>
                        <span class="user-row-note">
                            <Show when={!open}>
                                <Icon name="lock" size={12} />
                            </Show>
                            {`${open ? et('library.open') : deps.t('indicator.user.hidden')} · ${et('library.by', { author: card.author.handle })} · ${users}`}
                        </span>
                    </span>
                ),
                actions: () => (
                    <>
                        <Show when={open && deps.edit}>
                            {(edit) => (
                                <button
                                    type="button"
                                    class="search-star"
                                    title={et('library.fork')}
                                    aria-label={`${et('library.fork')} ${card.name}`}
                                    onClick={() =>
                                        edit()({ kind: 'fork', versionId: card.latestVersionId })
                                    }
                                >
                                    <Icon name="copy" />
                                </button>
                            )}
                        </Show>
                        <a
                            class="search-star"
                            href={localePath(
                                deps.locale,
                                `/indicator/${encodeURIComponent(card.slug)}`,
                            )}
                            target="_blank"
                            rel="noopener"
                            title={et('library.page')}
                            aria-label={`${et('library.page')} ${card.name}`}
                        >
                            <Icon name="link" />
                        </a>
                    </>
                ),
            },
        };
    };
    // Tải thêm không dựng lại các dòng đã có: tiêu điểm trên nút của chúng còn nguyên.
    const made = new WeakMap<IndicatorCard, UserRow>();
    const rows = createMemo(() =>
        cards().map((card) => {
            const row = made.get(card) ?? rowOf(card);
            made.set(card, row);
            return row;
        }),
    );

    return {
        rows,
        empty,
        search: et('library.search'),
        foot: () => (
            <>
                <p class="sr-only" role="status">
                    {cards().length === 0 ? empty() : ''}
                </p>
                <Show when={state() === 'failed'}>
                    <p class="search-notice" role="alert">
                        {et('library.failed')}
                    </p>
                </Show>
                <Show when={state() === 'failed' || cursor() !== null}>
                    {/* Không `disabled`: nút tắt giữa chừng làm rơi tiêu điểm của bàn phím. */}
                    <button
                        type="button"
                        class="props-text-button"
                        aria-disabled={state() === 'loading'}
                        onClick={() => state() !== 'loading' && void load()}
                    >
                        {state() === 'failed' ? deps.t('legend.retry') : et('library.more')}
                    </button>
                </Show>
            </>
        ),
    };
}
