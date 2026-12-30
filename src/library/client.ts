/** Client của thư viện chỉ báo ở trình duyệt, gọi qua proxy `/api/library/*`. */
import type { ErrorPosition } from '@core/api/client';
import type { Signal } from '@merix/formula';
import { retryExpired } from '../account/retry';
import type {
    IndicatorBundle,
    IndicatorDetail,
    IndicatorPage,
    IndicatorPatchInput,
    OwnIndicator,
    Published,
    PublishNew,
    PublishVersion,
    RunInput,
    RunResult,
    VersionSummary,
} from './types';

/**
 * Lỗi mạng hay đã huỷ: `status` 0, `code` `NETWORK`. `retryAfter`: số giây phải chờ.
 * `position`: chỗ sai trong mã vừa gửi. `ACCOUNT_MISMATCH`: phiên đã sang tài khoản khác ở tab
 * khác, phải tải lại trang.
 */
export type LibResult<T> =
    | { ok: true; data: T }
    | {
          ok: false;
          status: number;
          code: string;
          retryAfter?: number;
          position?: ErrorPosition;
      };

const NETWORK = { ok: false, status: 0, code: 'NETWORK' } as const;

/** Tài khoản mà trang này được dựng cho; proxy từ chối khi phiên là của người khác. */
const pageAccount = () => document.documentElement.dataset.account;

/** Request cần đăng nhập: trang của khách thì không gửi gì. */
async function accountCall<T>(
    path: string,
    method?: string,
    body?: unknown,
    signal?: AbortSignal,
): Promise<LibResult<T>> {
    const account = pageAccount();
    return account
        ? call<T>(path, method, body, signal, account)
        : { ok: false, status: 401, code: 'UNAUTHORIZED' };
}

/** Có tài khoản thì 401 vì phiên hết được thử lại một lần. */
function call<T>(
    path: string,
    method?: string,
    body?: unknown,
    signal?: AbortSignal,
    account?: string,
): Promise<LibResult<T>> {
    const once = () => send<T>(path, method, body, signal, account);
    return account ? retryExpired(once) : once();
}

async function send<T>(
    path: string,
    method = 'GET',
    body?: unknown,
    signal?: AbortSignal,
    account?: string,
): Promise<LibResult<T>> {
    try {
        const res = await fetch(`/api/library/${path}`, {
            method,
            signal,
            headers: {
                ...(account && { 'X-Merix-Account': account }),
                ...(body !== undefined && { 'Content-Type': 'application/json' }),
            },
            ...(body !== undefined && { body: JSON.stringify(body) }),
        });
        const data = await res.json().catch(() => null);
        if (signal?.aborted) return NETWORK;
        if (!res.ok) {
            const retryAfter = Number(res.headers.get('Retry-After'));
            return {
                ok: false,
                status: res.status,
                code: data?.code ?? 'UNKNOWN',
                ...(retryAfter > 0 && { retryAfter }),
                ...(data?.position && { position: data.position }),
            };
        }
        return data === null ? NETWORK : { ok: true, data: data as T };
    } catch {
        return NETWORK;
    }
}

/** Kết nối bị treo thì không tự báo lỗi: chỉ báo sẽ "đang tải" mãi, và form đăng khoá mãi. */
const BUNDLE_TIMEOUT_MS = 10_000;
/** Lần đăng bị cắt thì chưa biết đã xong hay chưa; form đăng tự kiểm lại được. */
const PUBLISH_TIMEOUT_MS = 20_000;

async function bundle(query: string) {
    const signal = AbortSignal.timeout(BUNDLE_TIMEOUT_MS);
    const res = await call<IndicatorBundle>(`bundle?${query}`, undefined, undefined, signal);
    if (!res.ok) return res;
    const { versions } = res.data;
    if (!Array.isArray(versions) || !versions.every((v) => typeof v === 'object' && v !== null))
        return NETWORK;
    // Backend chưa gửi `signals` thì coi như không có.
    for (const v of versions) v.signals ??= [];
    return res;
}

export function bundleById(versionId: number) {
    return bundle(`id=${versionId}`);
}

export function bundleByRefs(refs: readonly string[]) {
    return bundle(`refs=${encodeURIComponent(refs.join(','))}`);
}

export function searchLibrary(q: {
    q?: string;
    category?: string;
    signal?: Exclude<Signal, 'SELL'>;
    sort?: 'popular' | 'new' | 'liked';
    after?: string;
}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(q)) if (value) params.set(key, value);
    return call<IndicatorPage>(`indicators?${params}`);
}

export function myIndicators() {
    return accountCall<OwnIndicator[]>('mine');
}

const publish = (path: string, input: PublishVersion) =>
    accountCall<Published>(path, 'POST', input, AbortSignal.timeout(PUBLISH_TIMEOUT_MS));

export function publishNew(input: PublishNew) {
    return publish('mine', input);
}

export function publishVersion(indicatorId: number, input: PublishVersion) {
    return publish(`mine/${indicatorId}/versions`, input);
}

export function updateIndicator(indicatorId: number, patch: IndicatorPatchInput) {
    return accountCall<OwnIndicator>(`mine/${indicatorId}`, 'PATCH', patch);
}

/** Nhờ máy chủ tính một phiên bản đã đăng; chưa đăng nhập vẫn chạy được. */
export function runVersion(versionId: number, input: RunInput, signal?: AbortSignal) {
    return call<RunResult>(`run/${versionId}`, 'POST', input, signal, pageAccount());
}

/** Nhờ máy chủ tính một bản nháp có gọi chỉ báo ẩn; cần đăng nhập. */
export function runDraft(input: RunInput & { source: string }, signal?: AbortSignal) {
    return accountCall<RunResult>('draft-run', 'POST', input, signal);
}

/** Các phiên bản của một chỉ báo, mới trước. shortcut: máy chủ chỉ kể 100 bản mới nhất, cần thêm thì phân trang. */
export async function versionsOf(
    slug: string,
): Promise<LibResult<Pick<VersionSummary, 'versionId' | 'version' | 'visibility'>[]>> {
    const res = await call<Pick<IndicatorDetail, 'versions'>>(`indicators/${slug}`);
    if (!res.ok) return res;
    const { versions } = res.data;
    return Array.isArray(versions) ? { ok: true, data: versions } : NETWORK;
}

/** Mã nguồn bản ẩn của chính mình. */
export function ownSource(versionId: number) {
    return accountCall<{ source: string }>(`mine/versions/${versionId}/source`);
}

/** Đếm người dùng: không chờ, không báo lỗi. Khách không được đếm. */
export function recordUse(versionId: number): void {
    const account = pageAccount();
    if (!account) return;
    void fetch(`/api/library/uses/${versionId}`, {
        method: 'PUT',
        keepalive: true,
        headers: { 'X-Merix-Account': account },
    }).catch(() => {});
}
