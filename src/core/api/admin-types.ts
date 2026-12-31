/**
 * Kieu va logic thuan cua lop admin.
 *
 * # Vi sao tach khoi `admin.ts`
 *
 * `admin.ts` import `astro:env/server`, nen no chi ton tai trong runtime cua Astro — test
 * khong load duoc no. Nhung `jobNeedsAttention` la cho logic nghiep vu dang nam, va do la cho CAN
 * test nhat.
 *
 * Tach ra con dung huong tach lop: danh sach loai job va cach doc `stats` khong phu thuoc vao
 * chuyen ai goi HTTP nhu the nao.
 */

import type { PageTranslate } from '@core/i18n/page';
import { NO_VALUE } from '@core/i18n/format';
import type { AccountRole } from './account-types';

export { ACCOUNT_ROLES, type AccountRole } from './account-types';

/** Trang phan trang cua CRUD generic. */
export interface Page<T> {
    edges: { node: T; cursor: string }[];
    pageInfo: {
        hasNextPage: boolean;
        hasPreviousPage: boolean;
        totalCount: number | null;
        totalPage: number | null;
        totalIsEstimate: boolean;
    };
}

export interface JobRun {
    jobRunId: number;
    jobType: string;
    status: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
    requestedAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    attempts: number;
    stats: Record<string, unknown> | null;
    lastError: string | null;
}

export interface Alert {
    alertId: number;
    severity: string;
    /** CRITICAL, ERROR hoặc WARNING: cột sinh từ `severity`. */
    needsAttention: boolean;
    code: string;
    message: string;
    assetId: number | null;
    jobRunId: number | null;
    createdAt: string;
    acknowledgedAt: string | null;
}

/** Một nhóm của `open-groups`: mỗi mã một phần tử, kèm tối đa 20 cảnh báo mới nhất. */
export interface OpenGroup {
    code: string;
    severity: string;
    count: number;
    newestAt: string;
    newestAlertId: number;
    alerts: Pick<Alert, 'alertId' | 'severity' | 'message' | 'jobRunId' | 'createdAt'>[];
}

/**
 * `GET /api/v1/admin/alerts/open-counts`: cảnh báo chưa xác nhận theo mức, luôn đủ bốn khoá.
 * Số chính xác — backend giữ nó lúc ghi, không đếm lại mỗi lần tải trang.
 */
export type OpenAlertCounts = Record<'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL', number>;

/** Mô tả một loại job, cho ô chọn ở trang admin. */
export function jobTypeDescription(t: PageTranslate, jobType: JobType): string {
    return t(`jobType.${jobType}`);
}

/**
 * Mot job `SUCCEEDED` co the van co van de — `stats` cua no mang so ma loi.
 *
 * Day la phat hien ADR-026: mot job di het 1.754 ma voi 95% ma loi van ket thuc `SUCCEEDED`, va
 * so ma loi nam trong `stats` ma khong ai doc `stats` cua job thanh cong. Nen trang admin phai
 * **tu doc** `stats` va noi ra.
 */
export function jobNeedsAttention(t: PageTranslate, j: JobRun): string | null {
    if (j.status === 'FAILED' || j.status === 'CANCELLED') return null;
    const s = j.stats;
    if (!s) return null;

    const parts: string[] = [];
    const countOf = (k: string): number => {
        const v = s[k];
        return typeof v === 'number' && Number.isFinite(v) ? v : 0;
    };
    const failed = countOf('failed');
    const empty = countOf('empty');
    const skipped = countOf('skipped');

    if (failed > 0) parts.push(t('jobWarning.failed', failed));
    if (empty > 0) parts.push(t('jobWarning.empty', empty));
    if (skipped > 0) parts.push(t('jobWarning.skipped', skipped));

    return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Loai job co the xep tay tu trang admin.
 *
 * Danh sach nay **duoc test doi chieu voi `contracts/openapi.json`** (hop dong sinh tu backend, schema `JobType`).
 * Backend co test tuong ung doi chieu `JobType` voi danh sach handler. Chep tay giua nhieu noi thi hai ben lech nhau ma test van xanh, va trang
 * admin se gui mot loai job ma backend tu choi.
 */
export const JOB_TYPES = [
    'INGEST_UNIVERSE',
    'INGEST_PRICE',
    'INGEST_CORPORATE_ACTIONS',
    'INGEST_INDUSTRY',
    'INGEST_FOREIGN_TRADING',
    'INGEST_PROP_TRADING',
    'BUILD_CANONICAL_PRICES',
    'RECONCILE_SOURCES',
    'CLEAN_ACCOUNT_DATA',
    'CHECK_COVERAGE',
    'INGEST_NEWS_FEEDS',
    'INGEST_COMPANY_NEWS',
    'INGEST_DRIVERS',
    'SNAPSHOT_DRIVERS',
    'REBUILD_CALENDAR',
    'BUILD_SECTOR_INDEX',
    'REFIT_M0',
    'PUBLISH_M0',
    'EVALUATE_M0',
    'CHECK_M0_DRIFT',
    'ARCHIVE_RAW_PAYLOADS',
] as const;

export type JobType = (typeof JOB_TYPES)[number];

/** Mo ta ngan tung loai job, de nguoi van hanh khong phai doan tu ten. */
export interface DataSource {
    sourceId: number;
    code: string;
    displayName: string;
    baseUrl: string;
    licenceNote: string;
    priority: number;
    rateLimitPerMin: number;
    enabled: boolean;
    /** Nguồn này phục vụ chuỗi giá điều chỉnh cho biểu đồ và mô hình (VCI); nguồn thô thì không. */
    servesAdjustedReads: boolean;
    updatedAt: string;
}

/** Một tài khoản — `GET /api/v1/admin/users`. Không bao giờ có băm mật khẩu. */
export interface AppUser {
    appUserId: number;
    email: string;
    handle: string;
    displayName: string;
    isActive: boolean;
    role: AccountRole;
    emailVerifiedAt: string | null;
    locale: string;
    createdAt: string;
    updatedAt: string;
}

/** Một route `(nguồn, năng lực)` kèm trạng thái cầu dao — `GET /api/v1/admin/source-health`. */
export interface SourceRouteHealth {
    sourceCode: string;
    capability: string;
    /** Nhỏ hơn thì được hỏi trước. */
    priority: number;
    /** Công tắc của route (`data_source_capability.enabled`). */
    enabled: boolean;
    /**
     * Công tắc tổng của nguồn (`data_source.enabled`). Tắt thì route không bao giờ được thử, dù
     * `enabled` nói gì.
     */
    sourceEnabled: boolean;
    /** `0` cho route chưa từng được thử. */
    consecutiveFailures: number;
    openUntil: string | null;
    lastSuccessAt: string | null;
    lastError: string | null;
}

/** Các năng lực chỉ còn đúng một route đang chạy được (route bật và nguồn bật): không có dự phòng. */
export function singleSourceCapabilities(routes: SourceRouteHealth[]): Set<string> {
    const live = new Map<string, number>();
    for (const r of routes) {
        if (r.enabled && r.sourceEnabled) live.set(r.capability, (live.get(r.capability) ?? 0) + 1);
    }
    return new Set([...live].filter(([, n]) => n === 1).map(([cap]) => cap));
}

export type RouteState = 'sourceDisabled' | 'disabled' | 'open' | 'failing' | 'ok' | 'untried';

/**
 * Trạng thái hiển thị của một route.
 *
 * Thứ tự kiểm là thứ tự quan trọng: nguồn bị tắt ở công tắc tổng thì route của nó không bao giờ
 * được thử, nên không được hiện là "ổn" dù sức khoẻ cũ còn tốt; route bị tắt thì mọi thứ khác
 * không còn ý nghĩa; cầu dao đang mở (`openUntil` còn ở tương lai) nghĩa là route đang bị bỏ
 * qua dù đã đến lượt; thất bại liên tiếp mà cầu dao chưa mở là "đang xấu đi"; chưa có lần thành
 * công nào và chưa thất bại là "chưa thử" — khác với "ổn", vì chưa ai chứng minh nó chạy được.
 */
export function routeState(r: SourceRouteHealth, now: Date = new Date()): RouteState {
    if (!r.sourceEnabled) return 'sourceDisabled';
    if (!r.enabled) return 'disabled';
    if (r.openUntil !== null && new Date(r.openUntil).getTime() > now.getTime()) return 'open';
    if (r.consecutiveFailures > 0) return 'failing';
    if (r.lastSuccessAt === null) return 'untried';
    return 'ok';
}

/** Một dòng độ phủ của một cặp (nguồn, năng lực) trong một ngày. */
export interface CoverageRow {
    sourceCode: string;
    sourceName: string;
    capability: string;
    rowsWritten: number;
    targetsAttempted: number;
    targetsFailed: number;
    expectedRowsLow: number | null;
    status: 'OK' | 'LOW' | 'MISSING';
}

export interface CoverageResponse {
    date: string | null;
    items: CoverageRow[];
}

export type ReconciliationStatus = 'AGREE' | 'DISAGREE' | 'MISSING_LEFT' | 'MISSING_RIGHT';

export const RECONCILIATION_CHECKS = [
    'RAW_CLOSE',
    'ADJ_RETURN',
    'MATCHED_VOLUME',
    'FOREIGN_NET_VALUE',
] as const;

export type ReconciliationCheck = (typeof RECONCILIATION_CHECKS)[number];

export interface ReconciliationRow {
    symbol: string;
    checkCode: ReconciliationCheck;
    leftSourceCode: string;
    rightSourceCode: string;
    leftValue: number | null;
    rightValue: number | null;
    relativeDiff: number | null;
    status: ReconciliationStatus;
}

export interface ReconciliationCount {
    checkCode: ReconciliationCheck;
    status: ReconciliationStatus;
    count: number;
}

export interface ReconciliationResponse {
    date: string | null;
    checkCode: string | null;
    counts: ReconciliationCount[];
    items: ReconciliationRow[];
}

export interface NewsSighting {
    sourceCode: string;
    seenAt: string;
    tickers: string[];
}

export interface NewsItem {
    title: string;
    url: string;
    publishedAt: string | null;
    timeKnown: boolean;
    firstSeenAt: string;
    firstSourceCode: string;
    sightings: NewsSighting[];
    tickers: string[];
}

export interface NewsResponse {
    items: NewsItem[];
}

/** Mức nghiêm trọng của một trạng thái giám sát, để chọn màu huy hiệu. */
export type BadgeTone = 'good' | 'warn' | 'bad' | 'muted';

/** Màu huy hiệu của trạng thái độ phủ: thiếu là xấu nhất, thấp là cảnh báo. */
export function coverageTone(status: CoverageRow['status']): BadgeTone {
    if (status === 'MISSING') return 'bad';
    if (status === 'LOW') return 'warn';
    return 'good';
}

/** Màu huy hiệu của trạng thái đối chiếu; thiếu một phía chỉ ghi nhận, không báo động. */
export function reconciliationTone(status: ReconciliationStatus): BadgeTone {
    if (status === 'DISAGREE') return 'bad';
    if (status === 'AGREE') return 'good';
    return 'muted';
}

/** Giờ UTC đến phút, dạng `2026-11-07 09:30`. */
export function formatUtcMinute(iso: string): string {
    return iso.slice(0, 16).replace('T', ' ');
}

/**
 * Giờ đăng của một bài. Khi `timeKnown` là false thì `publishedAt` chỉ là 00:00 giờ Việt Nam
 * của ngày đó (17:00 UTC hôm trước), nên chỉ hiện ngày, tính theo giờ Việt Nam, kèm cờ
 * `dateOnly` để giao diện đánh dấu.
 */
export function formatPublished(
    publishedAt: string | null,
    timeKnown: boolean,
): { text: string; dateOnly: boolean } | null {
    if (publishedAt === null) return null;
    if (timeKnown) return { text: formatUtcMinute(publishedAt), dateOnly: false };
    const vn = new Date(new Date(publishedAt).getTime() + 7 * 3600_000);
    return { text: vn.toISOString().slice(0, 10), dateOnly: true };
}

/** Giá trị đối chiếu để hiển thị; thiếu một phía thì là dấu gạch. */
export function formatNumber(v: number | null): string {
    if (v === null || !Number.isFinite(v)) return NO_VALUE;
    return Math.abs(v) >= 1000
        ? Math.round(v).toLocaleString('en-US')
        : String(Number(v.toPrecision(6)));
}
