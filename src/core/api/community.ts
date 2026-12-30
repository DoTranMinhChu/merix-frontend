/**
 * Phần cộng đồng khi SSR: trang tác giả, bình luận, thông báo, kiểm duyệt. Không cache: ẩn, khoá và
 * xoá phải thấy ngay. Trình duyệt ghi qua `/api/community/*`, không qua đây.
 *
 * `data` của các hàm đọc là `null` khi backend trả 2xx mà không đọc được: trang coi đó là lỗi.
 */
import { isHandle } from './account-types';
import { checked, request, SSR_BUDGET_MS, type FetchState } from './client';
import type { Caller } from './account';
import type {
    AuthorProfile,
    CasePage,
    CaseView,
    CommentView,
    DecisionInput,
    NotificationItem,
    SocialPage,
    ThreadView,
} from '../../community/types';

/** Khách cũng đọc được; có token thì câu trả lời thêm phần `viewer`. */
export type Reader = Partial<Pick<Caller, 'token'>> & Pick<Caller, 'clientIp'>;

const query = (values: Record<string, string | null | undefined>): string => {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(values)) if (value) params.set(name, value);
    return params.size ? `?${params}` : '';
};

/** Từ chối tại chỗ: `encodeURIComponent('..')` vẫn là `..`, gửi đi thì thành một đường khác. */
const refused = (status: number, code: string): FetchState<never> => ({
    kind: 'error',
    status,
    code,
    message: code,
});

export async function getAuthor(
    caller: Reader,
    handle: string,
): Promise<FetchState<AuthorProfile | null>> {
    // Tên được giữ chỗ vẫn hỏi: tài khoản có thể có từ trước khi tên bị giữ.
    if (!isHandle(handle)) return refused(404, 'AUTHOR_NOT_FOUND');
    const res = checked(
        await request<AuthorProfile | null>(`/api/v1/authors/${handle}`, {
            ...caller,
            timeoutMs: SSR_BUDGET_MS.core,
        }),
        (a) =>
            [a?.handle, a?.displayName, a?.bio].every((v) => typeof v === 'string') &&
            typeof a?.followerCount === 'number',
    );
    // Thiếu `viewer` thì coi là khách.
    if (res.kind === 'ok' && res.data) res.data.viewer ??= null;
    return res;
}

const isId = (value: unknown) => typeof value === 'string' && /^[1-9]\d{0,17}$/.test(value);
const isComment = (value: Partial<CommentView> | null) =>
    isId(value?.commentId) &&
    typeof (value!.body ?? '') === 'string' &&
    typeof (value!.author ?? { handle: '' }).handle === 'string';
const isThread = (value: Partial<ThreadView> | null) =>
    isComment(value) &&
    Number.isSafeInteger(value!.replyCount) &&
    Array.isArray(value!.replies) &&
    value!.replies.every(isComment);
/** Đủ những gì trang dựng: thiếu một thứ thì trang vỡ giữa chừng, khi phần đầu đã gửi đi. */
const isSocialPage = (value: Partial<SocialPage> | null) =>
    isId(value?.indicatorId) &&
    Number.isSafeInteger(value!.likeCount) &&
    (!value!.pinned || isThread(value!.pinned)) &&
    Array.isArray(value!.comments) &&
    value!.comments.every(isThread);

/**
 * Hạn ngắn: trang chỉ báo không chờ phần bình luận. `slug`: thiếu nó thì chỉ báo không niêm yết trả 404.
 * `thread` nhận mã bất kỳ trong chuỗi.
 */
export async function getSocial(
    caller: Reader,
    indicatorId: string | number,
    where: { slug: string; before?: string | null; thread?: string | null },
): Promise<FetchState<SocialPage | null>> {
    const { slug, before, thread } = where;
    const res = await request<SocialPage | null>(
        `/api/v1/indicator-social/${indicatorId}${query({ slug, before, thread })}`,
        { ...caller, timeoutMs: SSR_BUDGET_MS.optional },
    );
    return res.kind === 'ok' && !isSocialPage(res.data) ? { kind: 'ok', data: null } : res;
}

export function getNotifications(caller: Caller) {
    return request<NotificationItem[] | null>('/api/v1/me/notifications', {
        ...caller,
        timeoutMs: SSR_BUDGET_MS.core,
    });
}

const isCase = (value: Partial<CaseView> | null) =>
    isId(value?.caseId) &&
    [
        value!.owner?.handle,
        value!.owner?.displayName,
        value!.target?.label,
        value!.target?.text,
    ].every((part) => typeof part === 'string') &&
    [value!.reports, value!.decisions, value!.recentLikers, value!.copies].every(Array.isArray);

/** Câu trả lời không đọc được là lỗi 502, không phải danh sách trống hay "đã ghi". */
export async function getQueue(
    caller: Caller,
    { state, before }: { state: 'open' | 'closed'; before?: string | null },
): Promise<FetchState<CasePage>> {
    const path = `/api/v1/moderation/queue${query({ state, before })}`;
    return checked(
        await request<CasePage>(path, caller),
        (page) => Array.isArray(page?.cases) && page.cases.every(isCase),
    );
}

/** Trả về vụ sau quyết định. */
export async function decide(caller: Caller, input: DecisionInput): Promise<FetchState<CaseView>> {
    return checked(
        await request<CaseView>('/api/v1/moderation/decisions', { ...caller, body: input }),
        isCase,
    );
}

const DOMAINS = '/api/v1/moderation/blocked-domains';

export async function getBlockedDomains(caller: Caller): Promise<FetchState<string[]>> {
    return checked(
        await request<string[]>(DOMAINS, caller),
        (list) => Array.isArray(list) && list.every((domain) => typeof domain === 'string'),
    );
}

/** Ít nhất hai phần ngăn bởi dấu chấm, chữ Latinh không dấu. */
const DOMAIN = /^[a-z\d-]+(?:\.[a-z\d-]+)+$/;

/**
 * Chép từ `normalise_domain` của backend (`community/src/moderation.rs`), để trang nói đúng tên miền sẽ
 * bị chặn. Phần đuôi chung như `com.vn` thì để backend từ chối.
 */
function bareDomain(typed: string): string | null {
    const host = typed
        .normalize('NFKC')
        .toLowerCase()
        .replaceAll('。', '.')
        .trim()
        .replace(/^[a-z]*:\/\//, '')
        .replace(/[/?#].*$/s, '')
        .replace(/^.*@/s, '')
        .replace(/:.*$/s, '')
        .replace(/\.+$/, '')
        .replace(/^www\.(?=.*\.)/, '');
    return host.length <= 253 && DOMAIN.test(host) ? host : null;
}

/** `data`: tên miền đã gửi đi. */
async function changeDomain(
    caller: Caller,
    method: 'PUT' | 'DELETE',
    typed: string,
): Promise<FetchState<string>> {
    const domain = bareDomain(typed);
    if (!domain) return refused(400, 'DOMAIN_INVALID');
    const res = await request<unknown>(`${DOMAINS}/${domain}`, { ...caller, method });
    if (res.kind === 'error') return res;
    // 204 mới là đã ghi; 2xx kèm trang bảo trì thì không.
    return res.unreadable ? refused(502, 'BAD_GATEWAY') : { kind: 'ok', data: domain };
}

/** `domain` như người kiểm duyệt gõ, cả khi dán nguyên một địa chỉ. */
export const putBlockedDomain = (caller: Caller, domain: string) =>
    changeDomain(caller, 'PUT', domain);

export const deleteBlockedDomain = (caller: Caller, domain: string) =>
    changeDomain(caller, 'DELETE', domain);
