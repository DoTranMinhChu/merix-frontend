/**
 * Đọc thư viện khi SSR. Không cache: gỡ khỏi thư viện hay kiểm duyệt gỡ phải thấy ngay.
 */
import { apiGet, SSR_BUDGET_MS, type FetchState } from './client';
import type {
    ColumnOutput,
    FillOutput,
    LevelOutput,
    PlotOutput,
    PlotStyle,
    ShapeOutput,
    ShapePoint,
} from '@merix/formula';
import type {
    AuthorRef,
    BundleImport,
    BundleVersion,
    IndicatorBundle,
    IndicatorCard,
    IndicatorDetail,
    IndicatorPage,
    PublicInput,
    RunResult,
    VersionRef,
} from '../../library/types';
import { pick, type ShapeOf } from './pick';

const get = <T>(path: string, clientIp: string) =>
    apiGet<T>(`/api/v1/${path}`, SSR_BUDGET_MS.core, clientIp);

/** 200 mà thân sai dạng: trang báo lỗi máy chủ, không hiện rỗng hay vỡ khi dựng. */
const MALFORMED = {
    kind: 'error',
    status: 503,
    code: 'BAD_GATEWAY',
    message: 'malformed answer',
} as const;
const isObjectList = (value: unknown) =>
    Array.isArray(value) && value.every((v) => typeof v === 'object' && v !== null);

export async function listIndicators(
    params: URLSearchParams,
    clientIp: string,
): Promise<FetchState<IndicatorPage>> {
    const res = await get<IndicatorPage | null>(`indicators?${params}`, clientIp);
    if (res.kind === 'error') return res;
    const data = res.data;
    if (!data || !isObjectList(data.items)) return MALFORMED;
    // Backend chưa gửi hai trường này thì coi như chưa ai thích và không có nhãn.
    for (const card of data.items) {
        card.likeCount ??= 0;
        card.signals ??= [];
    }
    return { kind: 'ok', data };
}

/** `slug` và `version` đã được trang kiểm mẫu. */
export async function getIndicator(
    slug: string,
    version: string | null,
    clientIp: string,
): Promise<FetchState<IndicatorDetail>> {
    const query = version ? `?version=${version}` : '';
    const res = await get<IndicatorDetail | null>(`indicators/${slug}${query}`, clientIp);
    if (res.kind === 'error') return res;
    const data = res.data;
    if (!data || !isObjectList([data.selected]) || !isObjectList(data.versions)) return MALFORMED;
    // Backend chưa gửi `signals` thì coi như không có.
    for (const v of [data.selected, ...data.versions]) v.signals ??= [];
    return { kind: 'ok', data };
}

/** Xoá mã nguồn ở mọi tầng, trừ của đối tượng tự ghi là `OPEN`: thiếu mức cũng là ẩn. */
function hideSources(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(hideSources);
    if (typeof value !== 'object' || value === null) return value;
    const open = (value as { visibility?: unknown }).visibility === 'OPEN';
    return Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [
            key,
            key === 'source' && !open ? null : hideSources(inner),
        ]),
    );
}

const AUTHOR = { handle: null, displayName: null } satisfies ShapeOf<AuthorRef>;

const VERSION_REF = {
    versionId: null,
    slug: null,
    name: null,
    version: null,
    author: AUTHOR,
    authorLocked: null,
    state: null,
} satisfies ShapeOf<VersionRef>;

const PAGE = {
    items: {
        indicatorId: null,
        slug: null,
        name: null,
        summary: null,
        category: null,
        visibility: null,
        author: AUTHOR,
        latestVersionId: null,
        latestVersion: null,
        publishedAt: null,
        useCount: null,
        likeCount: null,
        derivedFrom: VERSION_REF,
        signals: null,
    } satisfies ShapeOf<IndicatorCard>,
    nextCursor: null,
} satisfies ShapeOf<IndicatorPage>;

const BUNDLE = {
    roots: { ref: null, versionId: null } satisfies ShapeOf<IndicatorBundle['roots'][number]>,
    versions: {
        versionId: null,
        slug: null,
        name: null,
        version: null,
        author: AUTHOR,
        visibility: null,
        source: null,
        runsOnServer: null,
        signals: null,
        overlay: null,
        inputs: {
            name: null,
            type: { kind: null },
            defaultValue: null,
            title: null,
            min: null,
            max: null,
            step: null,
        } satisfies ShapeOf<PublicInput>,
        imports: { alias: null, versionId: null } satisfies ShapeOf<BundleImport>,
        latest: { versionId: null, version: null } satisfies ShapeOf<BundleVersion['latest']>,
        derivedFrom: VERSION_REF,
    } satisfies ShapeOf<BundleVersion>,
    problems: { ref: null, code: null } satisfies ShapeOf<IndicatorBundle['problems'][number]>,
} satisfies ShapeOf<IndicatorBundle>;

/** Danh sách thẻ, không có mã nguồn nào. */
export const pickPage = (data: unknown): unknown => pick(data, PAGE);
/** Các phiên bản trong trang của một chỉ báo, không có gì khác của trang ấy. */
export const pickVersions = (data: unknown): unknown =>
    pick(data, { versions: { versionId: null, version: null, visibility: null } });
/** Bundle với mã nguồn của riêng các bản `OPEN`. */
export const pickBundle = (data: unknown): unknown => hideSources(pick(data, BUNDLE));

const STYLE = {
    color: null,
    width: null,
    opacity: null,
    lineStyle: null,
    baseline: null,
    offset: null,
    trackPrice: null,
} satisfies ShapeOf<PlotStyle>;

const RUN = {
    times: null,
    causal: null,
    output: {
        plots: {
            plotId: null,
            title: null,
            kind: null,
            pane: null,
            values: null,
            style: STYLE,
            colors: null,
        } satisfies ShapeOf<PlotOutput>,
        levels: {
            level: null,
            title: null,
            pane: null,
            style: STYLE,
        } satisfies ShapeOf<LevelOutput>,
        fills: {
            title: null,
            pane: null,
            lower: null,
            upper: null,
            color: null,
            opacity: null,
            offset: null,
        } satisfies ShapeOf<FillOutput>,
        shapes: {
            title: null,
            shape: null,
            location: null,
            size: null,
            color: null,
            pane: null,
            points: { index: null, price: null, text: null } satisfies ShapeOf<ShapePoint>,
        } satisfies ShapeOf<ShapeOutput>,
        filter: null,
        buy: null,
        sell: null,
        columns: {
            columnId: null,
            name: null,
            format: null,
            decimals: null,
            colorScale: null,
            align: null,
            values: null,
        } satisfies ShapeOf<ColumnOutput>,
        truncated: null,
    } satisfies ShapeOf<RunResult['output']>,
} satisfies ShapeOf<RunResult>;

/** Chỉ giữ các trường của `RunResult`, ở mọi tầng. */
export const pickRun = (data: unknown): unknown => pick(data, RUN);
