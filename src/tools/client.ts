/**
 * Client trình duyệt của lọc mã, kiểm thử ở máy chủ và cảnh báo, gọi qua proxy `/api/tools/*`.
 * Không ném: mọi lỗi là một `Result`.
 */
import type { Result } from '../account/client';
import type {
    AlertFire,
    AlertInput,
    AlertPatch,
    AlertView,
    FormulaTarget,
    ScanRequest,
    ScanStatus,
    TestReply,
    TestRequest,
} from './types';

const NETWORK = { ok: false, status: 0, code: 'NETWORK' } as const;
/** Đủ cho thân 140 KB đi lên trên đường truyền 10 KB/s; request treo không được chờ mãi. */
const TIMEOUT_MS = 30_000;

export type ToolsClient = ReturnType<typeof createToolsClient>;

export function createToolsClient(fetcher: typeof fetch = fetch) {
    async function call<T>(
        method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
        path: string,
        body?: unknown,
        keepalive?: boolean,
    ): Promise<Result<T>> {
        try {
            // Trang thuộc về một tài khoản, còn cookie là chung của mọi tab: proxy so hai bên.
            const account = document.documentElement.dataset.account;
            const res = await fetcher(`/api/tools/${path}`, {
                method,
                headers: {
                    ...(account && { 'X-Merix-Account': account }),
                    ...(body !== undefined && { 'Content-Type': 'application/json' }),
                },
                ...(body !== undefined && { body: JSON.stringify(body) }),
                keepalive,
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok) {
                const retryAfter = Number(res.headers.get('Retry-After'));
                return {
                    ok: false,
                    status: res.status,
                    code: data?.code ?? 'UNKNOWN',
                    ...(retryAfter > 0 && { retryAfter }),
                };
            }
            // Chỉ DELETE trả lời rỗng (204); chỗ khác là thân đứt giữa chừng.
            return data === null && method !== 'DELETE' ? NETWORK : { ok: true, data: data as T };
        } catch {
            return NETWORK;
        }
    }

    const scanPath = (id: string) => `scans/${encodeURIComponent(id)}`;
    const alertPath = (id: string) => `alerts/${encodeURIComponent(id)}`;

    return {
        startScan: (req: ScanRequest) => call<ScanStatus>('POST', 'scans', req),
        scan: (id: string) => call<ScanStatus>('GET', scanPath(id)),
        /** Không chờ, không báo lỗi; `keepalive` để vẫn đi khi trang đang đóng. */
        cancelScan(id: string): void {
            void call('DELETE', scanPath(id), undefined, true);
        },
        /** Chỉ cho công thức có phần ẩn; công thức mở chạy trong trình duyệt. */
        runTest: (target: FormulaTarget, req: TestRequest) =>
            'versionId' in target
                ? call<TestReply>('POST', `tests/${target.versionId}`, req)
                : call<TestReply>('POST', 'draft-tests', { ...req, source: target.source }),
        alerts: () => call<AlertView[]>('GET', 'alerts'),
        createAlert: (input: AlertInput) => call<AlertView>('POST', 'alerts', input),
        updateAlert: (id: string, patch: AlertPatch) =>
            call<AlertView>('PATCH', alertPath(id), patch),
        deleteAlert: (id: string) => call<null>('DELETE', alertPath(id)),
        fires: () => call<AlertFire[]>('GET', 'alert-fires'),
    };
}
