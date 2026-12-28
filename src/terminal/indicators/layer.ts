// Dựa trên broker_intelligence `frontend/src/panes/engine-plan.ts`, phần vẽ chỉ báo của
// `frontend/src/components/ChartPanel.tsx` và `frontend/src/indicators/volume-profile.ts`
// (`profileOptions`) (`750b1eb`); đã sửa: mỗi phiên bản một khung, không có composition hay lớp giá
// phụ; dựng lại theo chữ ký từng phiên bản; chiều cao khung báo một lần sau khi kéo xong (PF1);
// chỉ báo dao động đưa vào khung giá đọc thang riêng ẩn (PF9); VPVR bỏ `tickAt`, `auctionsApart`.
// Không import Solid hay catalog chữ: trang mã cũng dùng file này.
import {
    INDICATOR_HEIGHT_RATIO,
    VOLUME_HEIGHT_RATIO,
    type Bar,
    type IChart,
    type ILineSeries,
    type LinePoint,
    type VolumeProfileOptions,
} from '@merix/chart';
import { MAX_OFFSET } from './catalogue';
import type { IndicatorInstance } from './instance';
import { builtinById } from './registry';
import { effectiveParams, placementOf, resolveInstance, type Resolved } from './resolve';

export interface IndicatorReading {
    readonly id: string;
    /** `'main'` hoặc id khung con. */
    readonly paneId: string;
    readonly values: readonly { color: string; value: number | null }[];
    readonly hidden: boolean;
    readonly error: boolean;
}

export interface IndicatorLayer {
    set(list: readonly IndicatorInstance[]): void;
    recompute(): void;
    valuesAt(index: number): readonly IndicatorReading[];
    onHeights(cb: (heights: Readonly<Record<string, number>>) => void): () => void;
    dispose(): void;
}

export const paneIdOf = (instanceId: string): string => 'pane:' + instanceId;

const MAIN = 'main';
/** Khung mà `addVolumePane` của engine tạo. */
const VOLUME = 'volume';
const HEIGHT_EPSILON = 0.005;
/** Kéo thanh chia phát một lần đổi bố cục mỗi lần di chuột: chờ kéo xong mới báo (PF1). */
const HEIGHT_SETTLE_MS = 250;

interface Built {
    inst: IndicatorInstance;
    /** Chữ ký dựng: đổi thì gỡ và dựng lại; không gồm `height`. */
    readonly key: string;
    /** Khung vẽ, cũng là `paneId` của dòng chú giải. */
    readonly pane: string;
    /** Khung do phiên bản này tạo, gỡ cùng nó. */
    readonly ownPane: string | null;
    plots: readonly ILineSeries[];
    levels: readonly ILineSeries[];
    fills: readonly ILineSeries[];
    /** `null`: không chạy công thức (ẩn, Khối lượng, VPVR). */
    resolved: Resolved | null;
    height: number | undefined;
}

/** Khung vẽ của phiên bản, khi Khối lượng đang hiện hay không. */
function paneOf(inst: IndicatorInstance, volumeShown: boolean): string {
    const def = builtinById(inst.defId)!;
    if (inst.hidden === true) return MAIN;
    if (def.source === null) return VOLUME;
    if (placementOf(inst) === 'main') return MAIN;
    return def.onVolume === true && inst.pane === undefined && volumeShown
        ? VOLUME
        : paneIdOf(inst.id);
}

/**
 * Phiên bản đang có khung con của riêng nó trong danh sách: không ẩn, không vẽ ở khung giá, không
 * phải Vol MA nằm trong khung Khối lượng. Đổi chỗ khung chỉ đếm những phiên bản này (PF14).
 */
export function hasOwnPane(inst: IndicatorInstance, list: readonly IndicatorInstance[]): boolean {
    const volumeShown = list.some((each) => each.defId === 'volume' && !each.hidden);
    const pane = paneOf(inst, volumeShown);
    return pane !== MAIN && (pane !== VOLUME || inst.defId === 'volume');
}

/** VPVR theo tham số đã lọc của nó; bỏ phiên đấu giá luôn tắt vì nến ngày không tách được. */
function profileOptions(inst: IndicatorInstance): VolumeProfileOptions {
    const params = effectiveParams(inst);
    return {
        rows: Number(params['rows']),
        width: Number(params['width']) / 100,
        placement: params['placeLeft'] === true ? 'left' : 'right',
        valueArea: Number(params['valueArea']) / 100,
        developingPoc: params['developingPoc'] === true,
        excludeAuction: false,
        ...(inst.colors && { colors: inst.colors }),
    };
}

/**
 * Kẹp `offset` trong `MAX_OFFSET` (trần `displacement` của Ichimoku). Không kẹp theo số nến đã tải:
 * độ lệch phải như nhau dù lịch sử ngắn hay dài, kẻo đường lệch dời chỗ khi nến cũ nạp thêm.
 */
const shiftOf = (offset: number) => Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, offset));

function shifted(
    values: readonly (number | null)[],
    offset: number,
    colors: readonly (string | null)[] | null,
): LinePoint[] {
    const shift = shiftOf(offset);
    const points: LinePoint[] = [];
    values.forEach((value, at) => {
        const index = at + shift;
        // Lệch ra trước nến đầu đã tải thì không có chỗ vẽ: bỏ điểm, không rút ngắn độ lệch. Lệch
        // về sau nến cuối thì engine vẫn vẽ (đám mây Ichimoku đi trước).
        if (index < 0) return;
        const color = colors?.[at] ?? null;
        // Thiếu khoá chứ không gán `undefined`, để điểm không màu theo màu của series.
        points.push(color === null ? { index, value } : { index, value, color });
    });
    return points;
}

function draw(entry: Built, count: number): void {
    const resolved = entry.resolved;
    if (resolved === null) return;
    resolved.plots.forEach((plot, i) =>
        entry.plots[i]?.setPoints(
            plot.hidden ? [] : shifted(plot.values, plot.offset, plot.colors),
        ),
    );
    // `addPriceLine` của engine chỉ vẽ ở khung giá, nên mức là đường phẳng trong khung chỉ báo.
    resolved.levels.forEach((level, i) =>
        entry.levels[i]?.setPoints(
            Array.from({ length: count }, (_, index) => ({ index, value: level.value })),
        ),
    );
    resolved.fills.forEach((fill, i) =>
        entry.fills[i]?.setBand(
            shifted(fill.lower, fill.offset, null),
            shifted(fill.upper, fill.offset, null),
            fill.opacity,
        ),
    );
}

export function createIndicatorLayer(chart: IChart): IndicatorLayer {
    const built = new Map<string, Built>();
    let current: readonly IndicatorInstance[] = [];
    /**
     * Nến của lần `set` hay `recompute` gần nhất (mỗi lần đổi dữ liệu ô đều gọi `recompute`):
     * `chart.bars()` chép cả mảng, nên rê chuột đọc ở đây thay vì chép lại mỗi lần.
     */
    let bars: readonly Bar[] = [];
    let profileKey = 'null';
    const defaultVolume = chart.volumeStyle();
    let volumeKey = JSON.stringify(defaultVolume);
    /** Màu người dùng chọn đục một nửa như màu mặc định của engine (`#rrggbb80`). */
    function styleVolume(colors: IndicatorInstance['colors']): void {
        const half = (chosen: string | undefined, fallback: string) =>
            chosen === undefined ? fallback : chosen + '80';
        const style = {
            upColor: half(colors?.['up'], defaultVolume.upColor),
            downColor: half(colors?.['down'], defaultVolume.downColor),
        };
        if (JSON.stringify(style) === volumeKey) return;
        volumeKey = JSON.stringify(style);
        chart.setVolumeStyle(style);
    }
    const listeners = new Set<(heights: Readonly<Record<string, number>>) => void>();
    /** Tỉ lệ chiều cao đã biết của mỗi khung, để chỉ báo khi người dùng kéo. */
    let known: Record<string, number> = {};
    /** Đang trong `set`: đổi bố cục là của chính lớp, không phải người dùng kéo. */
    let applying = false;
    let settle: ReturnType<typeof setTimeout> | undefined;

    function build(
        inst: IndicatorInstance,
        pane: string,
        key: string,
        bars: readonly Bar[],
    ): Built {
        const def = builtinById(inst.defId)!;
        const empty = { inst, key, pane, plots: [], levels: [], fills: [], resolved: null };
        if (inst.hidden === true || def.volumeProfile === true) {
            return { ...empty, ownPane: null, height: undefined };
        }
        if (def.source === null) {
            chart.addVolumePane();
            return { ...empty, ownPane: VOLUME, height: undefined };
        }
        const ownPane = pane === paneIdOf(inst.id) ? pane : null;
        if (ownPane !== null) chart.addPane(ownPane);
        const entry: Built = { ...empty, ownPane, height: undefined };
        addSeries(entry, resolveInstance(inst, bars));
        draw(entry, bars.length);
        return entry;
    }

    /** Dựng series theo kết quả tính, trong khung đã có của phiên bản. */
    function addSeries(entry: Built, resolved: Resolved): void {
        const { inst, pane } = entry;
        // Chỉ báo dao động trong khung giá đọc thang riêng ẩn, không ép nến theo 0–100 (PF9).
        const oscillator = pane === MAIN && placementOf({ ...inst, pane: undefined }) === 'own';
        const where = {
            paneId: pane,
            ...(oscillator ? { ownScale: { group: inst.id, side: 'overlay' as const } } : {}),
        };
        entry.resolved = resolved;
        entry.plots = resolved.plots.map((plot) =>
            chart.addLineSeries({
                ...where,
                shape: plot.shape,
                style: {
                    color: plot.color,
                    ...(plot.width === null ? {} : { lineWidth: plot.width }),
                },
            }),
        );
        entry.levels = resolved.levels.map((level) => {
            const line = chart.addLineSeries({
                ...where,
                style: { color: level.color, lineWidth: 1, dash: level.dash },
            });
            // Mức đọc trên trục, bằng màu của nó, như broker_intelligence.
            line.setAxisLabel('level');
            return line;
        });
        entry.fills = resolved.fills.map((fill) =>
            chart.addLineSeries({ ...where, style: { color: fill.color, lineWidth: 1 } }),
        );
    }

    function removeSeries(entry: Built): void {
        for (const series of [...entry.plots, ...entry.levels, ...entry.fills]) series.remove();
    }

    function teardown(entry: Built): void {
        removeSeries(entry);
        if (entry.ownPane !== null) chart.removePane(entry.ownPane);
    }

    /** Khung đã kéo lệch quá ngưỡng so với tỉ lệ đã biết, theo id phiên bản. */
    function moved(): Record<string, number> {
        const now = chart.paneHeights();
        const out: Record<string, number> = {};
        for (const entry of built.values()) {
            if (entry.ownPane === null) continue;
            const ratio = now[entry.ownPane];
            const was = known[entry.ownPane];
            if (ratio === undefined || was === undefined) continue;
            if (Math.abs(ratio - was) > HEIGHT_EPSILON) out[entry.inst.id] = ratio;
        }
        return out;
    }

    function report(): void {
        settle = undefined;
        const heights = moved();
        if (Object.keys(heights).length === 0) return;
        known = chart.paneHeights();
        for (const listener of listeners) listener(heights);
    }

    const unsubscribe = chart.subscribeLayoutChange(() => {
        if (applying || Object.keys(moved()).length === 0) return;
        clearTimeout(settle);
        settle = setTimeout(report, HEIGHT_SETTLE_MS);
    });

    function set(list: readonly IndicatorInstance[]): void {
        applying = true;
        /** Khung `set` này tạo hoặc đặt chiều cao: chỉ chúng được cập nhật tỉ lệ đã biết. */
        const touched: string[] = [];
        try {
            const volume = list.find((inst) => inst.defId === 'volume' && !inst.hidden);
            const signed = (inst: IndicatorInstance | undefined) =>
                // Màu khối lượng đổi tại chỗ (`setVolumeStyle`): không dựng lại khung.
                inst && { ...inst, height: undefined, colors: undefined };
            const wanted = new Map(
                list.map((inst) => {
                    const pane = paneOf(inst, volume !== undefined);
                    // Gỡ khung khối lượng là gỡ mọi đường trong đó: Vol MA dựng lại theo Khối lượng.
                    const host = pane === VOLUME && inst !== volume ? signed(volume) : null;
                    return [
                        inst.id,
                        { inst, pane, key: JSON.stringify([pane, signed(inst), host]) },
                    ];
                }),
            );

            for (const [id, entry] of built) {
                if (wanted.get(id)?.key === entry.key) continue;
                teardown(entry);
                built.delete(id);
            }

            styleVolume(list.find((inst) => inst.defId === 'volume')?.colors);
            bars = chart.bars();
            const heights: Record<string, number> = {};
            // Khối lượng dựng trước: Vol MA vẽ vào khung của nó.
            const volumeFirst = [...wanted.values()].sort(
                (a, b) => Number(b.inst.defId === 'volume') - Number(a.inst.defId === 'volume'),
            );
            for (const { inst, pane, key } of volumeFirst) {
                let entry = built.get(inst.id);
                const fresh = entry === undefined;
                if (entry === undefined) {
                    entry = build(inst, pane, key, bars);
                    built.set(inst.id, entry);
                    if (entry.ownPane !== null) touched.push(entry.ownPane);
                }
                entry.inst = inst;
                if (entry.ownPane !== null && (fresh || entry.height !== inst.height)) {
                    // Mới dựng mà không có `height` thì giữ mặc định của `addPane`; bỏ `height` thì về
                    // đúng mặc định đó của engine.
                    const height =
                        inst.height ??
                        (fresh
                            ? undefined
                            : entry.ownPane === VOLUME
                              ? VOLUME_HEIGHT_RATIO
                              : INDICATOR_HEIGHT_RATIO);
                    if (height !== undefined) heights[entry.ownPane] = height;
                }
                entry.height = inst.height;
            }
            if (Object.keys(heights).length > 0) chart.setPaneHeights(heights);
            touched.push(...Object.keys(heights));

            // Khung con xếp theo thứ tự danh sách, ngay dưới khung giá.
            list.flatMap((inst) => built.get(inst.id)?.ownPane ?? []).forEach((id, at) => {
                const now = chart.panes().findIndex((pane) => pane.id === id);
                if (now !== at + 1) chart.movePane(id, at + 1 - now);
            });

            const vpvr = list.find(
                (inst) => builtinById(inst.defId)?.volumeProfile === true && !inst.hidden,
            );
            const profile = vpvr === undefined ? null : profileOptions(vpvr);
            if (JSON.stringify(profile) !== profileKey) {
                profileKey = JSON.stringify(profile);
                chart.setVolumeProfile(profile);
            }
            current = list;
        } finally {
            applying = false;
            // Khung khác giữ tỉ lệ đã biết: một lần kéo đang chờ báo vẫn được báo.
            const now = chart.paneHeights();
            for (const pane of touched) if (now[pane] !== undefined) known[pane] = now[pane];
        }
    }

    function recompute(): void {
        bars = chart.bars();
        for (const entry of built.values()) {
            if (entry.resolved === null) continue;
            const resolved = resolveInstance(entry.inst, bars);
            entry.resolved = resolved;
            // Lỗi cho kết quả rỗng: số series đổi khi vào hay ra khỏi lỗi, nên dựng lại series
            // (giữ khung) thì phiên bản lỗi lúc dựng vẫn hồi lại.
            if (
                resolved.plots.length !== entry.plots.length ||
                resolved.levels.length !== entry.levels.length ||
                resolved.fills.length !== entry.fills.length
            ) {
                removeSeries(entry);
                addSeries(entry, resolved);
            }
            draw(entry, bars.length);
        }
    }

    function valuesAt(index: number): readonly IndicatorReading[] {
        return current.map((inst): IndicatorReading => {
            const entry = built.get(inst.id);
            const base = {
                id: inst.id,
                paneId: entry?.pane ?? MAIN,
                hidden: inst.hidden === true,
                error: entry?.resolved?.error === true,
            };
            if (entry?.ownPane === VOLUME && inst.defId === 'volume') {
                const bar = bars[index];
                const style = chart.volumeStyle();
                const color = bar && bar.close < bar.open ? style.downColor : style.upColor;
                return { ...base, values: [{ color, value: bar?.volume ?? null }] };
            }
            const plots = entry?.resolved?.plots ?? [];
            return {
                ...base,
                values: plots
                    .filter((plot) => !plot.hidden)
                    .map((plot) => {
                        // Đường vẽ lệch thì nến `index` đọc giá trị tính ở nến `index - offset`.
                        const at = index - shiftOf(plot.offset);
                        return {
                            color: plot.colors?.[at] ?? plot.color,
                            value: plot.values[at] ?? null,
                        };
                    }),
            };
        });
    }

    return {
        set,
        recompute,
        valuesAt,
        onHeights(cb) {
            listeners.add(cb);
            return () => listeners.delete(cb);
        },
        dispose() {
            unsubscribe();
            clearTimeout(settle);
            listeners.clear();
            for (const entry of built.values()) teardown(entry);
            built.clear();
            if (profileKey !== 'null') chart.setVolumeProfile(null);
            profileKey = 'null';
            current = [];
        },
    };
}
