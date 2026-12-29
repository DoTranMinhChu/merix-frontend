/**
 * HTTP client gọi main-service.
 *
 * Chỉ dùng ở phía SSR (Astro frontmatter). Trình duyệt không bao giờ gọi thẳng backend ở Phase 1
 * — nhờ vậy `BACKEND_URL` không lộ ra client và không cần cấu hình CORS cho user page.
 *
 * # Lỗi mang MÃ, không mang chữ hiển thị (ADR-035)
 *
 * Trước ADR-035, ba hàm gọi API ở hai file lặp lại cùng ~35 dòng `AbortController` / parse lỗi /
 * `catch`, và mỗi bản tự đặt một câu tiếng Việt cho lỗi mạng. Hai hệ quả: sửa một chỗ sót hai
 * chỗ, và chữ lỗi người dùng thấy nằm rải trong tầng mạng.
 *
 * Nay chỉ có **một** [`request`]. Nó trả `code`; chữ do [`errorMessage`] của i18n quyết định.
 * `message` vẫn được giữ lại nhưng **không phải để hiển thị** — nó là chi tiết kỹ thuật cho log
 * và cho trường hợp mã lạ.
 */
import { BACKEND_URL } from 'astro:env/server';

export class ApiError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
    ) {
        super(message);
        this.name = 'ApiError';
    }
}

/** Chỗ sai trong mã nguồn mà người gọi vừa gửi, đếm từ 1. */
export interface ErrorPosition {
    line: number;
    column: number;
}

function positionOf(value: unknown): ErrorPosition | null {
    const { line, column } = (value ?? {}) as Record<string, unknown>;
    const counts = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;
    return counts(line) && counts(column) ? { line, column } : null;
}

/** Trạng thái đường truyền, tách biệt với trạng thái dự báo. */
export type FetchState<T> =
    /** `unreadable`: 2xx khác 204 mà thân không phải JSON; `data` khi đó là `null`. */
    | { kind: 'ok'; data: T; unreadable?: true }
    /** `retryAfter`: số giây của header `Retry-After` trên 429 và 503. */
    | {
          kind: 'error';
          status: number;
          code: string;
          message: string;
          retryAfter?: number;
          position?: ErrorPosition;
      };

/** 2xx mà thân sai dạng (trang bảo trì của proxy, thân đứt giữa chừng) là lỗi máy chủ. */
export function checked<T>(res: FetchState<T>, valid: (data: T | null) => boolean): FetchState<T> {
    return res.kind === 'error' || valid(res.data)
        ? res
        : { kind: 'error', status: 502, code: 'BAD_GATEWAY', message: 'malformed answer' };
}

interface RequestOptions {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    /** Bearer token của endpoint cần đăng nhập. */
    token?: string;
    /** Body JSON. Có body thì `method` mặc định là POST. */
    body?: unknown;
    /** Chuỗi JSON gửi nguyên, cho proxy không được phép đọc rồi ghi lại. Thay cho `body`. */
    rawBody?: string;
    timeoutMs?: number;
    /** IP trình duyệt, gửi làm `X-Forwarded-For` để rate limit đếm theo người dùng, không theo SSR. */
    clientIp?: string;
    /** Huỷ sớm hơn hạn, ví dụ khi trình duyệt đã bỏ request. */
    signal?: AbortSignal;
}

/**
 * Một lượt gọi backend.
 *
 * Mọi hàm gọi API trong ứng dụng đi qua đây. Không nhân bản vòng `try/catch/finally` ở nơi khác:
 * chính việc nhân bản là thứ đã làm ba bản xử lý lỗi lệch nhau.
 */
export async function request<T>(
    path: string,
    options: RequestOptions = {},
): Promise<FetchState<T>> {
    const { token, body } = options;
    const sent = options.rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
    const { timeoutMs = sent ? 15000 : 8000 } = options;
    const method = options.method ?? (sent === undefined ? 'GET' : 'POST');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        // Đúng một IP, lấy từ socket qua `clientAddress`; không bao giờ chuyển tiếp header của client.
        if (options.clientIp) headers['X-Forwarded-For'] = options.clientIp;
        if (sent !== undefined) headers['Content-Type'] = 'application/json';

        const res = await fetch(`${BACKEND_URL}${path}`, {
            method,
            headers,
            body: sent,
            signal: options.signal
                ? AbortSignal.any([controller.signal, options.signal])
                : controller.signal,
        });

        const parsed = (await res.json().catch(() => null)) as
            ({ code?: string; message?: string } & Record<string, unknown>) | null;

        if (!res.ok) {
            const waits = res.status === 429 || res.status === 503;
            const retryAfter = waits ? Number(res.headers.get('Retry-After')) : 0;
            const position = positionOf(parsed?.position);
            return {
                ...(retryAfter > 0 && { retryAfter }),
                ...(position && { position }),
                kind: 'error',
                status: res.status,
                // Mã của backend là thứ quyết định chữ hiển thị. Không có mã thì `UNKNOWN`, và
                // `errorMessage` sẽ rơi về câu dựa trên mã trạng thái HTTP.
                code: parsed?.code ?? 'UNKNOWN',
                message: parsed?.message ?? `HTTP ${res.status}`,
            };
        }
        // 204 không có body: `parsed` là `null`.
        const unreadable = parsed === null && res.status !== 204;
        return { kind: 'ok', data: parsed as T, ...(unreadable && { unreadable }) };
    } catch (e) {
        // Backend không với tới được, hoặc quá hạn. KHÔNG được im lặng trả dữ liệu rỗng — trang
        // phải nói rõ. Phân biệt hai nhánh vì người dùng xử lý khác nhau: hết hạn thì thử lại
        // được, không kết nối được thì không.
        const timedOut = e instanceof Error && e.name === 'AbortError';
        return {
            kind: 'error',
            status: 0,
            code: timedOut ? 'TIMEOUT' : 'BACKEND_UNREACHABLE',
            message: e instanceof Error ? e.message : String(e),
        };
    } finally {
        clearTimeout(timer);
    }
}

/** GET công khai, không token. */
export function apiGet<T>(
    path: string,
    timeoutMs = 3000,
    clientIp?: string,
): Promise<FetchState<T>> {
    return request<T>(path, { timeoutMs, clientIp });
}

/** Hạn riêng cho từng lời gọi backend khi SSR: phần phụ 1,5 s, phần lõi 3 s. */
export const SSR_BUDGET_MS = { optional: 1500, core: 3000 } as const;
