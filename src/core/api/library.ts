/**
 * Đọc thư viện khi SSR. Không cache: gỡ khỏi thư viện hay kiểm duyệt gỡ phải thấy ngay.
 */
import { apiGet, SSR_BUDGET_MS } from './client';
import type { IndicatorDetail, IndicatorPage } from '../../library/types';

const get = <T>(path: string, clientIp: string) =>
    apiGet<T>(`/api/v1/${path}`, SSR_BUDGET_MS.core, clientIp);

export function listIndicators(params: URLSearchParams, clientIp: string) {
    return get<IndicatorPage>(`indicators?${params}`, clientIp);
}

/** `slug` và `version` đã được trang kiểm mẫu. */
export function getIndicator(slug: string, version: string | null, clientIp: string) {
    const query = version ? `?version=${version}` : '';
    return get<IndicatorDetail>(`indicators/${slug}${query}`, clientIp);
}
