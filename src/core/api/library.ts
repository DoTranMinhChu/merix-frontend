/**
 * Đọc thư viện khi SSR. Không cache: gỡ khỏi thư viện hay kiểm duyệt gỡ phải thấy ngay.
 */
import { apiGet, SSR_BUDGET_MS } from './client';
import type {
    ColumnOutput,
    FillOutput,
    LevelOutput,
    PlotOutput,
    PlotStyle,
    ShapeOutput,
    ShapePoint,
} from '@merix/formula';
import type { IndicatorDetail, IndicatorPage, RunResult } from '../../library/types';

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

/** Xoá mã nguồn ở mọi tầng, trừ của đối tượng tự ghi là `OPEN`: thiếu mức cũng là ẩn. */
export function hideSources(value: unknown): unknown {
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

/** Các trường được giữ lại; `null` là một giá trị đơn, hay một dãy giá trị đơn. */
type Shape = { readonly [key: string]: Shape } | null;
/** Bắt buộc nêu đủ trường của `T`, nên hợp đồng thêm trường thì đây là lỗi biên dịch. */
type ShapeOf<T> = Record<keyof T, Shape>;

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

function pick(value: unknown, shape: Shape): unknown {
    if (Array.isArray(value)) return value.map((item) => pick(item, shape));
    const isObject = typeof value === 'object' && value !== null;
    // Không đúng loại thì bỏ: chữ ở chỗ của đối tượng, hay đối tượng ở chỗ của giá trị đơn.
    if (!shape) return isObject ? null : value;
    if (!isObject) return null;
    return Object.fromEntries(
        Object.entries(shape)
            .filter(([key]) => Object.hasOwn(value, key))
            .map(([key, inner]) => [key, pick((value as Record<string, unknown>)[key], inner)]),
    );
}

/** Chỉ giữ các trường của `RunResult`, ở mọi tầng. */
export const pickRun = (data: unknown): unknown => pick(data, RUN);
