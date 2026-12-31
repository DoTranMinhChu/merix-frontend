/** Tách khỏi `admin.ts` vì file đó import `astro:env/server`, test không nạp được. */

import type { PageTranslate } from '@core/i18n/page';
import { NO_VALUE } from '@core/i18n/format';
import type { AccountRole } from './account-types';

export { ACCOUNT_ROLES, type AccountRole } from './account-types';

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

export type OpenAlertCounts = Record<'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL', number>;

export function jobTypeDescription(t: PageTranslate, jobType: JobType): string {
    return t(`jobType.${jobType}`);
}

/** Job `SUCCEEDED` vẫn có thể có mã lỗi trong `stats`. `null`: không có gì để báo. */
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

/** Khớp schema `JobType` của `contracts/openapi.json` (có test đối chiếu). */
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

export interface DataSource {
    sourceId: number;
    code: string;
    displayName: string;
    baseUrl: string;
    licenceNote: string;
    priority: number;
    rateLimitPerMin: number;
    enabled: boolean;
    /** Nguồn này phục vụ chuỗi giá điều chỉnh. */
    servesAdjustedReads: boolean;
    updatedAt: string;
}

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

export interface SourceRouteHealth {
    sourceCode: string;
    capability: string;
    /** Nhỏ hơn thì được hỏi trước. */
    priority: number;
    /** Công tắc của route (`data_source_capability.enabled`). */
    enabled: boolean;
    /** Công tắc của cả nguồn; tắt thì route không được thử dù `enabled` nói gì. */
    sourceEnabled: boolean;
    /** `0` cho route chưa từng được thử. */
    consecutiveFailures: number;
    openUntil: string | null;
    lastSuccessAt: string | null;
    lastError: string | null;
}

/** Năng lực chỉ còn đúng một route bật ở nguồn bật. */
export function singleSourceCapabilities(routes: SourceRouteHealth[]): Set<string> {
    const live = new Map<string, number>();
    for (const r of routes) {
        if (r.enabled && r.sourceEnabled) live.set(r.capability, (live.get(r.capability) ?? 0) + 1);
    }
    return new Set([...live].filter(([, n]) => n === 1).map(([cap]) => cap));
}

export type RouteState = 'sourceDisabled' | 'disabled' | 'open' | 'failing' | 'ok' | 'untried';

/** Thứ tự kiểm là thứ tự ưu tiên; `untried` khác `ok` vì chưa có lần nào thành công. */
export function routeState(r: SourceRouteHealth, now: Date = new Date()): RouteState {
    if (!r.sourceEnabled) return 'sourceDisabled';
    if (!r.enabled) return 'disabled';
    if (r.openUntil !== null && new Date(r.openUntil).getTime() > now.getTime()) return 'open';
    if (r.consecutiveFailures > 0) return 'failing';
    if (r.lastSuccessAt === null) return 'untried';
    return 'ok';
}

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

export type BadgeTone = 'good' | 'warn' | 'bad' | 'muted';

export function coverageTone(status: CoverageRow['status']): BadgeTone {
    if (status === 'MISSING') return 'bad';
    if (status === 'LOW') return 'warn';
    return 'good';
}

export function reconciliationTone(status: ReconciliationStatus): BadgeTone {
    if (status === 'DISAGREE') return 'bad';
    if (status === 'AGREE') return 'good';
    return 'muted';
}

export function formatUtcMinute(iso: string): string {
    return iso.slice(0, 16).replace('T', ' ');
}

/**
 * Khi `timeKnown` là false, `publishedAt` là 00:00 giờ Việt Nam (17:00 UTC hôm trước): chỉ hiện ngày
 * theo giờ Việt Nam.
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

export function formatNumber(v: number | null): string {
    if (v === null || !Number.isFinite(v)) return NO_VALUE;
    return Math.abs(v) >= 1000
        ? Math.round(v).toLocaleString('en-US')
        : String(Number(v.toPrecision(6)));
}
