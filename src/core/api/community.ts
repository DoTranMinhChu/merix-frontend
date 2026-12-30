/**
 * Phần cộng đồng khi SSR: trang tác giả, bình luận, thông báo, kiểm duyệt. Không cache: ẩn, khoá và
 * xoá phải thấy ngay. Trình duyệt ghi qua `/api/community/*`, không qua đây.
 *
 * `data` của các hàm đọc là `null` khi backend trả 2xx mà không đọc được: trang coi đó là lỗi.
 */
import { isHandle } from './account-types';
import { request, SSR_BUDGET_MS, type FetchState } from './client';
import type { Caller } from './account';
import type {
    AuthorProfile,
    CasePage,
    DecisionInput,
    NotificationItem,
    SocialPage,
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
    const res = await request<AuthorProfile | null>(`/api/v1/authors/${handle}`, {
        ...caller,
        timeoutMs: SSR_BUDGET_MS.core,
    });
    if (res.kind === 'error') return res;
    const author = res.data;
    const complete =
        [author?.handle, author?.displayName, author?.bio].every((v) => typeof v === 'string') &&
        typeof author?.followerCount === 'number';
    // Thiếu `viewer` thì coi là khách.
    return { kind: 'ok', data: complete ? { ...author, viewer: author.viewer ?? null } : null };
}

/** Hạn ngắn: trang chỉ báo không chờ phần bình luận. `thread` nhận mã bất kỳ trong chuỗi. */
export function getSocial(
    caller: Reader,
    indicatorId: string | number,
    { before, thread }: { before?: string | null; thread?: string | null } = {},
) {
    return request<SocialPage | null>(
        `/api/v1/indicator-social/${indicatorId}${query({ before, thread })}`,
        { ...caller, timeoutMs: SSR_BUDGET_MS.optional },
    );
}

export function getNotifications(caller: Caller) {
    return request<NotificationItem[] | null>('/api/v1/me/notifications', {
        ...caller,
        timeoutMs: SSR_BUDGET_MS.core,
    });
}

export function getQueue(
    caller: Caller,
    { state, before }: { state: 'open' | 'closed'; before?: string | null },
) {
    return request<CasePage | null>(`/api/v1/moderation/queue${query({ state, before })}`, caller);
}

export function decide(caller: Caller, input: DecisionInput) {
    return request<unknown>('/api/v1/moderation/decisions', { ...caller, body: input });
}

const DOMAINS = '/api/v1/moderation/blocked-domains';

export function getBlockedDomains(caller: Caller) {
    return request<string[] | null>(DOMAINS, caller);
}

/** Ít nhất hai phần ngăn bởi dấu chấm; chữ có dấu vẫn được vì có tên miền như thế. */
const DOMAIN = /^[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)+$/u;

async function changeDomain(
    caller: Caller,
    method: 'PUT' | 'DELETE',
    typed: string,
): Promise<FetchState<unknown>> {
    const domain = typed
        .normalize('NFKC')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/[/?#].*$/s, '');
    if (!DOMAIN.test(domain)) return refused(400, 'DOMAIN_INVALID');
    return request(`${DOMAINS}/${encodeURIComponent(domain)}`, { ...caller, method });
}

/** `domain` như người kiểm duyệt gõ, cả khi dán nguyên một địa chỉ. */
export const putBlockedDomain = (caller: Caller, domain: string) =>
    changeDomain(caller, 'PUT', domain);

export const deleteBlockedDomain = (caller: Caller, domain: string) =>
    changeDomain(caller, 'DELETE', domain);
