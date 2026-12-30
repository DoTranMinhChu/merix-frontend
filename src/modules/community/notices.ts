/** Câu, liên kết và ghi chú của từng thông báo. Chỉ dùng ở máy chủ (catalog cộng đồng). */
import { handleError } from '@core/api/account-types';
import { localePath, type Locale } from '@core/i18n';
import { communityCatalog, communityT, type CommunityKey } from '@core/i18n/community';
import { formatCount, formatFixed, NO_VALUE } from '@core/i18n/format';
import type { NotificationItem } from '../../community/types';
import { slugError } from '../../library/text';
import { writeDate } from '../../terminal/i18n/dates';
import { SYMBOL_PATTERN } from '../../terminal/workspace/watchlists';

export interface NoticeView {
    text: string;
    /** `null` khi thứ được nói tới không còn mở được. */
    href: string | null;
    /** Chữ thuần, có thể nhiều dòng. */
    note: string | null;
}

/** Bỏ ký tự đảo chiều: tên người khác đặt không được đổi thứ tự chữ của cả câu. */
export const plain = (text: string) => text.replace(/\p{Bidi_Control}/gu, '');

/** Khoá ghép từ dữ liệu của backend; không có trong catalog thì `null`. */
const known = (key: string): CommunityKey | null =>
    Object.hasOwn(communityCatalog.vi, key) ? (key as CommunityKey) : null;

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** Hai chữ số lẻ như trên biểu đồ, tới bốn khi có: mức đã điều chỉnh, chỉ báo dao động nhỏ. */
function price(locale: Locale, value: unknown): string | null {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    const decimals = String(Number(value.toFixed(4))).split('.')[1]?.length ?? 0;
    return formatFixed(locale, value, Math.max(2, decimals));
}

/**
 * Chỉ báo so với mức người dùng đặt (`alertLevel`), hay giá đóng cửa so với đường của chỉ báo (`null`):
 * câu sau như của hình vẽ. Thông báo cũ không có trường này thì không biết là câu nào.
 */
function alertSentence({ kind, alertLevel }: NotificationItem['detail']) {
    if (kind !== 'INDICATOR') return known(`notice.ALERT.${kind}`);
    if (alertLevel === null) return 'notice.ALERT.DRAWING';
    return alertLevel === undefined ? 'notice.ALERT.INDICATOR.old' : 'notice.ALERT.INDICATOR';
}

/** Cảnh báo đã xảy ra, hay đã dừng. `null` khi thiếu thứ mà câu phải nói. */
function alertView({ detail, count }: NotificationItem, locale: Locale): NoticeView | null {
    const t = communityT(locale);
    const { symbol, kind, condition, session, message, stopReason } = detail;
    const label = isText(detail.label) && plain(detail.label);
    if (!isText(symbol) || !SYMBOL_PATTERN.test(symbol) || !label) return null;
    const chart = localePath(locale, `/asset/${symbol}`);

    if (stopReason) {
        const reason = known(`notice.stop.${stopReason}`);
        return {
            text: t('notice.ALERT.stopped', { label, symbol }),
            // Trang Cảnh báo mà câu này nhắc tới nằm ở biểu đồ.
            href: chart,
            note: reason && t('notice.reason', { reason: t(reason, { symbol }) }),
        };
    }
    const sentence = alertSentence(detail);
    const is = known(`notice.is.${condition}`);
    const close = price(locale, detail.close);
    const level = price(locale, detail.level);
    const alertLevel = price(locale, detail.alertLevel);
    if (!sentence || !close || !isText(session)) return null;
    if (kind !== 'FORMULA' && !(is && level)) return null;
    if (sentence === 'notice.ALERT.INDICATOR' && !alertLevel) return null;
    const text = t(sentence, {
        symbol,
        label,
        close,
        level: level ?? '',
        alertLevel: alertLevel ?? '',
        is: is ? t(is) : '',
        session: writeDate(session, locale),
    });
    const times = formatCount(locale, count);
    return {
        text: [
            text,
            count > 1 && t('notice.ALERT.times', { times }),
            detail.repeat === false && t('notice.ALERT.once'),
        ]
            .filter(Boolean)
            .join(' '),
        href: chart,
        note: isText(message) ? t('notice.message', { message: plain(message) }) : null,
    };
}

/**
 * `null`: loại mà bản này chưa biết, hay mục thiếu tên. Người trong ban quản trị không bao giờ có tên
 * ở đây.
 */
export function noticeView(item: NotificationItem, locale: Locale): NoticeView | null {
    const t = communityT(locale);
    if (!item) return null;
    const { kind, actor, indicator, count } = item;
    if (actor && !(isText(actor.displayName) && isText(actor.handle))) return null;
    if (indicator && !isText(indicator.name)) return null;
    const detail = item.detail ?? {};

    const vars = {
        // Luôn kèm handle: tên hiển thị là chữ tự do, ai cũng đặt được là "Quản trị MERIX".
        name: actor ? `${plain(actor.displayName)} (@${actor.handle})` : t('notice.someone'),
        n: formatCount(locale, count - 1),
        indicator: indicator ? plain(indicator.name) : t('notice.anIndicator'),
        version: detail.version ?? NO_VALUE,
    };
    const slug = indicator?.slug;
    const page =
        slug && slugError(slug) !== 'SLUG_INVALID'
            ? localePath(locale, `/indicator/${slug}`)
            : null;
    const id = /^[1-9]\d*$/.test(item.commentId ?? '') ? item.commentId : null;
    const thread = page && id ? `${page}?thread=${id}#comment-${id}` : page;

    switch (kind) {
        case 'COMMENT':
        case 'REPLY':
            return {
                text: t(`notice.${kind}.${count > 1 ? 'many' : 'one'}`, vars),
                href: thread,
                note: null,
            };
        case 'FOLLOW': {
            const author = actor && handleError(actor.handle) !== 'HANDLE_INVALID';
            return {
                text: t(`notice.FOLLOW.${count > 1 ? 'many' : 'one'}`, vars),
                href: author ? localePath(locale, `/u/${actor.handle}`) : null,
                note: null,
            };
        }
        case 'NEW_VERSION':
            return { text: t('notice.NEW_VERSION', vars), href: page, note: null };
        case 'SOURCE_READ':
            return {
                text: t('notice.SOURCE_READ', vars),
                href: page,
                note: isText(detail.reason)
                    ? t('notice.reason', { reason: plain(detail.reason) })
                    : null,
            };
        case 'MODERATION': {
            const sentence = known(`notice.${detail.action}.${detail.targetKind}`);
            if (!sentence) return null;
            const rule = known(`rule.${detail.rule}`);
            const note = [
                rule && t('notice.reason', { reason: t(rule) }),
                isText(detail.note) && t('notice.note', { note: plain(detail.note) }),
            ].filter(Boolean);
            const back = detail.action === 'RESTORE';
            return {
                text: t(sentence, vars),
                href: back ? (detail.targetKind === 'COMMENT' ? thread : page) : null,
                note: note.length ? note.join('\n') : null,
            };
        }
        case 'ALERT':
            return alertView({ ...item, detail }, locale);
        default:
            return null;
    }
}

export interface Notice extends NoticeView {
    id: string;
    at: string;
}

/** `items` xếp mới trước, như backend trả. */
export function groupNotices(items: NotificationItem[], locale: Locale) {
    const unread: Notice[] = [];
    const earlier: Notice[] = [];
    for (const item of items) {
        const view = noticeView(item, locale);
        if (view)
            (item.read ? earlier : unread).push({ ...view, id: item.notificationId, at: item.at });
    }
    // Mốc của cái mới nhất đang hiện, nguyên chuỗi: thứ tới sau, hay bị bỏ qua, vẫn là chưa đọc.
    return { unread, earlier, upTo: unread[0]?.at ?? null };
}
