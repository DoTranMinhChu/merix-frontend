/**
 * Phần cộng đồng khi SSR: trang tác giả, bình luận, thông báo, kiểm duyệt. Không cache: ẩn, khoá và
 * xoá phải thấy ngay. Trình duyệt ghi qua `/api/community/*`, không qua đây.
 */
import { request, SSR_BUDGET_MS } from './client';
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

export function getAuthor(caller: Reader, handle: string) {
    return request<AuthorProfile>(`/api/v1/authors/${encodeURIComponent(handle)}`, {
        ...caller,
        timeoutMs: SSR_BUDGET_MS.core,
    });
}

/** Hạn ngắn: trang chỉ báo không chờ phần bình luận. `thread` nhận mã bất kỳ trong chuỗi. */
export function getSocial(
    caller: Reader,
    indicatorId: string | number,
    { before, thread }: { before?: string | null; thread?: string | null } = {},
) {
    return request<SocialPage>(
        `/api/v1/indicator-social/${indicatorId}${query({ before, thread })}`,
        { ...caller, timeoutMs: SSR_BUDGET_MS.optional },
    );
}

export function getNotifications(caller: Caller) {
    return request<NotificationItem[]>('/api/v1/me/notifications', {
        ...caller,
        timeoutMs: SSR_BUDGET_MS.core,
    });
}

export function getQueue(
    caller: Caller,
    { state, before }: { state: 'open' | 'closed'; before?: string | null },
) {
    return request<CasePage>(`/api/v1/moderation/queue${query({ state, before })}`, caller);
}

export function decide(caller: Caller, input: DecisionInput) {
    return request<unknown>('/api/v1/moderation/decisions', { ...caller, body: input });
}

const DOMAINS = '/api/v1/moderation/blocked-domains';

export function getBlockedDomains(caller: Caller) {
    return request<string[]>(DOMAINS, caller);
}

/** `domain` như người kiểm duyệt gõ; backend tự rút về tên miền. */
export function putBlockedDomain(caller: Caller, domain: string) {
    return request<unknown>(`${DOMAINS}/${encodeURIComponent(domain)}`, {
        ...caller,
        method: 'PUT',
    });
}

export function deleteBlockedDomain(caller: Caller, domain: string) {
    return request<unknown>(`${DOMAINS}/${encodeURIComponent(domain)}`, {
        ...caller,
        method: 'DELETE',
    });
}
