/**
 * Quản trị viên đọc mã nguồn ẩn (có lý do, có ghi sổ) và xem sổ ghi.
 *
 * Mã nguồn chỉ đi trong thân của câu trả lời POST: không vào URL, không vào nhật ký, không được
 * giữ lại ở SSR. `contract.test.ts` so các kiểu ở đây với hợp đồng.
 */
import { adminGet, adminPost } from './admin';
import type { Caller } from './account';
import { checked, type FetchState } from './client';

export interface SourceReadInput {
    versionId: number;
    reason: string;
}

export interface HiddenSource {
    slug: string;
    version: string;
    /** Tên người dùng của tác giả, không có `@`. */
    author: string;
    source: string;
}

export interface AuditEntry {
    sequence: number;
    at: string;
    /** `null`: máy chủ tự ghi. */
    actor: string | null;
    action: string;
    /** `null`: dòng không nói về chỉ báo nào, như khoá một tài khoản. */
    slug: string | null;
    version: string | null;
    /** Mã số của `version`, thứ `SourceReadInput` nhận. `null`: dòng về cả chỉ báo. */
    versionId: number | null;
    detail: Record<string, unknown>;
}

export interface AuditPage {
    /** Mới nhất đứng đầu. */
    items: AuditEntry[];
    /** `false`: chuỗi băm đứt trong trang này. Các dòng mới nhất bị xoá thì không phát hiện được. */
    intact: boolean;
    nextBefore: number | null;
}

export const REASON_MIN = 20;
export const REASON_MAX = 500;

/** Lý do như backend sẽ lưu, hoặc điều sai của nó. Đếm ký tự như backend (điểm mã, bỏ hai đầu). */
export function checkReason(raw: string): { reason: string } | { wrong: 'short' | 'long' } {
    const reason = raw.replaceAll('\r\n', '\n').trim();
    const length = [...reason].length;
    if (length < REASON_MIN) return { wrong: 'short' };
    return length > REASON_MAX ? { wrong: 'long' } : { reason };
}

/** Mỗi lần gọi là một lần đọc: backend ghi sổ và gửi thư cho tác giả. Không tự gọi lại khi lỗi. */
export async function readHiddenSource(
    input: SourceReadInput,
    caller: Caller,
): Promise<FetchState<HiddenSource>> {
    const res = await adminPost<HiddenSource>('/api/v1/admin/source-reads', caller, input);
    return checked(
        res,
        (d) =>
            !!d &&
            [d.slug, d.version, d.author, d.source].every((part) => typeof part === 'string'),
    );
}

export async function listAudit(
    before: string | null,
    caller: Caller,
): Promise<FetchState<AuditPage>> {
    const query = new URLSearchParams({ limit: '50', ...(before && { before }) });
    const res = await adminGet<AuditPage>(`/api/v1/admin/indicator-audit?${query}`, caller);
    return checked(
        res,
        (page) =>
            // Thiếu `intact` thì không biết sổ còn nguyên hay không: coi là lỗi, không coi là lành.
            typeof page?.intact === 'boolean' &&
            Array.isArray(page.items) &&
            page.items.every((entry) => typeof entry?.action === 'string'),
    );
}
