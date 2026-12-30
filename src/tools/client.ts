/**
 * Client trình duyệt của lọc mã, kiểm thử ở máy chủ và cảnh báo, gọi qua proxy `/api/tools/*`.
 * Không ném: mọi lỗi là một `Result`. `code` là `signIn` khi phiên đã hết hay chưa đăng nhập.
 */
import { retryExpired } from '../account/retry';
import type { LibResult as Result } from '../library/client';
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

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export type ToolsClient = ReturnType<typeof createToolsClient>;

export function createToolsClient(fetcher: typeof fetch = fetch) {
    async function send<T>(
        method: Method,
        path: string,
        body: unknown,
        keepalive: boolean | undefined,
        account: string | undefined,
    ): Promise<Result<T>> {
        try {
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
                    ...(data?.position && { position: data.position }),
                };
            }
            // Đã xoá là 204; chỗ khác, thân rỗng là đứt giữa chừng.
            const answered = method === 'DELETE' ? res.status === 204 : data !== null;
            return answered ? { ok: true, data: data as T } : NETWORK;
        } catch {
            return NETWORK;
        }
    }

    async function call<T>(
        method: Method,
        path: string,
        body?: unknown,
        keepalive?: boolean,
    ): Promise<Result<T>> {
        // Trang thuộc về một tài khoản, còn cookie là chung của mọi tab: proxy so hai bên.
        const account = document.documentElement.dataset.account;
        const once = () => send<T>(method, path, body, keepalive, account);
        const res = await (account ? retryExpired(once) : once());
        return !res.ok && res.code === 'UNAUTHORIZED'
            ? { ok: false, status: 401, code: 'signIn' }
            : res;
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
        /** `keepalive`: chờ hoàn tác xong mới gửi, nên có khi gửi lúc trang đang đóng. */
        deleteAlert: (id: string) => call<null>('DELETE', alertPath(id), undefined, true),
        fires: () => call<AlertFire[]>('GET', 'alert-fires'),
    };
}
