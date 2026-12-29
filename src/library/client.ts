/** Client của thư viện chỉ báo ở trình duyệt, gọi qua proxy `/api/library/*`. */
import type {
    IndicatorBundle,
    IndicatorPage,
    IndicatorPatchInput,
    OwnIndicator,
    Published,
    PublishNew,
    PublishVersion,
} from './types';

/** Lỗi mạng: `status` 0, `code` `NETWORK`. */
export type LibResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string };

const NETWORK = { ok: false, status: 0, code: 'NETWORK' } as const;

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<LibResult<T>> {
    try {
        const res = await fetch(`/api/library/${path}`, {
            method,
            ...(body !== undefined && {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) return { ok: false, status: res.status, code: data?.code ?? 'UNKNOWN' };
        return data === null ? NETWORK : { ok: true, data: data as T };
    } catch {
        return NETWORK;
    }
}

export function bundleById(versionId: number) {
    return call<IndicatorBundle>(`bundle?id=${versionId}`);
}

export function bundleByRefs(refs: readonly string[]) {
    return call<IndicatorBundle>(`bundle?refs=${encodeURIComponent(refs.join(','))}`);
}

export function searchLibrary(q: {
    q?: string;
    category?: string;
    sort?: 'popular' | 'new';
    after?: string;
}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(q)) if (value) params.set(key, value);
    return call<IndicatorPage>(`indicators?${params}`);
}

export function myIndicators() {
    return call<OwnIndicator[]>('mine');
}

export function publishNew(input: PublishNew) {
    return call<Published>('mine', 'POST', input);
}

export function publishVersion(indicatorId: number, input: PublishVersion) {
    return call<Published>(`mine/${indicatorId}/versions`, 'POST', input);
}

export function updateIndicator(indicatorId: number, patch: IndicatorPatchInput) {
    return call<OwnIndicator>(`mine/${indicatorId}`, 'PATCH', patch);
}

/** Đếm người dùng: không chờ, không báo lỗi. */
export function recordUse(versionId: number): void {
    void fetch(`/api/library/uses/${versionId}`, { method: 'PUT', keepalive: true }).catch(
        () => {},
    );
}
