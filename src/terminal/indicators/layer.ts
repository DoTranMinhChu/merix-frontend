// Không import Solid hay catalog chữ: gói nhẹ của trang mã cũng dùng file này.
import {
    INDICATOR_HEIGHT_RATIO,
    themeStyles,
    VOLUME_HEIGHT_RATIO,
    type Bar,
    type IChart,
    type ILineSeries,
    type LinePoint,
    type SeriesMarker,
    type VolumeProfileOptions,
} from '@merix/chart';
import type {
    BarsRef,
    Failure,
    FailureReason,
    Ran,
    SafeOutput,
    UserDefId,
} from '../formula/protocol';
import { defaultColour, onTheme } from '../theme';
import { MAX_OFFSET } from './catalogue';
import type { IndicatorInstance } from './instance';
import { builtinById } from './registry';
import {
    effectiveParams,
    EMPTY,
    placementOf,
    resolveInstance,
    resolveSample,
    styled,
    type Resolved,
} from './resolve';
import { isUserDefId, onUserInfo, userHost, userInfo } from './user';

export interface IndicatorReading {
    readonly id: string;
    /** `'main'` hoặc id khung con. */
    readonly paneId: string;
    /**
     * Chưa có kết quả thì các đường lấy từ lần chạy mẫu, giá trị `null`. `plotId` vắng khi không
     * đặt cảnh báo được: Khối lượng, và đường vẽ lùi về trước vì không có giá trị ở nến mới nhất.
     */
    readonly values: readonly {
        title: string;
        color: string;
        value: number | null;
        plotId?: string;
    }[];
    readonly hidden: boolean;
    readonly error: boolean;
    /** Đang tải, hay đang chờ kết quả cho nến mới nhất. */
    readonly pending: boolean;
    /** `null` khi không lỗi và với mọi chỉ báo dựng sẵn. */
    readonly failure: FailureReason | null;
    /** Kết quả gần nhất của chỉ báo người dùng. */
    readonly output?: SafeOutput;
}

export interface IndicatorLayer {
    set(list: readonly IndicatorInstance[]): void;
    recompute(): void;
    /**
     * Bỏ kết quả đang giữ và mọi kết quả còn trên đường về. Gọi ngay trước khi thay nến bằng dữ
     * liệu không phải là nến đang có đi tiếp.
     */
    forget(): void;
    valuesAt(index: number): readonly IndicatorReading[];
    onHeights(cb: (heights: Readonly<Record<string, number>>) => void): () => void;
    /**
     * `valuesAt` đổi mà không do `set` hay `recompute`: worker vừa trả lời, hoặc host vừa tải xong
     * một chỉ báo.
     */
    onAsync(cb: () => void): () => void;
    dispose(): void;
}

export const paneIdOf = (instanceId: string): string => 'pane:' + instanceId;

const MAIN = 'main';
/** Khung mà `addVolumePane` của engine tạo. */
const VOLUME = 'volume';
const HEIGHT_EPSILON = 0.005;
/** Kéo thanh chia phát một lần đổi bố cục mỗi lần di chuột: chờ kéo xong mới báo. */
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
    /** Series rỗng mang dấu, khi công thức chỉ có dấu mà không có đường nào. */
    marks: ILineSeries | null;
    /** `looksOf` của kết quả mà các series trên được dựng theo. */
    looks: string;
    /** Đọc thang giá của nến (không phải khung con hay thang riêng ẩn). */
    onPrice: boolean;
    /** `null`: không chạy công thức (ẩn, Khối lượng, VPVR). */
    resolved: Resolved | null;
    height: number | undefined;
}

/** Nằm ngoài `Built` để đổi kiểu hay khung (dựng lại series) không phải chạy lại công thức. */
interface UserRun {
    /** Host, công thức và tham số: đổi thì mọi kết quả trước đó bỏ đi. */
    readonly key: string;
    /** Số lần đã gọi, và số thứ tự của lần gọi mà ba trường dưới thuộc về. */
    asked: number;
    settled: number;
    bars: readonly Bar[];
    output: SafeOutput | null;
    failure: FailureReason | null;
}

/** Mỗi lớp một số, để hai ô có cùng id phiên bản không thay việc của nhau trong host. */
let layers = 0;

function paneOf(inst: IndicatorInstance, volumeShown: boolean): string {
    const def = builtinById(inst.defId);
    if (inst.hidden === true) return MAIN;
    if (def?.source === null) return VOLUME;
    if (placementOf(inst) === 'main') return MAIN;
    return def?.onVolume === true && inst.pane === undefined && volumeShown
        ? VOLUME
        : paneIdOf(inst.id);
}

/**
 * Không ẩn, không vẽ ở khung giá, không phải Vol MA nằm trong khung Khối lượng. Đổi chỗ khung chỉ
 * đếm những phiên bản này.
 */
export function hasOwnPane(inst: IndicatorInstance, list: readonly IndicatorInstance[]): boolean {
    const volumeShown = list.some((each) => each.defId === 'volume' && !each.hidden);
    const pane = paneOf(inst, volumeShown);
    return pane !== MAIN && (pane !== VOLUME || inst.defId === 'volume');
}

/** Phiên đấu giá luôn tắt vì nến ngày không tách được. */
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

/** Không kẹp theo số nến đã tải: đường lệch sẽ dời chỗ khi nến cũ nạp thêm. */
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
        // Lệch ra trước nến đầu thì bỏ điểm, không rút ngắn độ lệch. Lệch về sau nến cuối thì
        // engine vẫn vẽ.
        if (index < 0) return;
        const color = colors?.[at] ?? null;
        // Thiếu khoá chứ không gán `undefined`, để điểm không màu theo màu của series.
        points.push(color === null ? { index, value } : { index, value, color });
    });
    return points;
}

/** Những gì nằm trong tuỳ chọn của series: đổi thì phải dựng lại series. */
const looksOf = ({ plots, levels, fills, shapes }: Resolved): string =>
    JSON.stringify([
        plots.map((plot) => [plot.shape, plot.color, plot.width]),
        levels.map((level) => [level.color, level.dash]),
        fills.map((fill) => fill.color),
        plots.length === 0 && shapes.length > 0,
    ]);

/** Cùng các series nhưng không có số nào. */
const blank = (resolved: Resolved): Resolved => ({
    ...resolved,
    plots: resolved.plots.map((plot) => ({ ...plot, values: [], colors: null })),
    fills: resolved.fills.map((fill) => ({ ...fill, lower: [], upper: [] })),
    shapes: resolved.shapes.map((shape) => ({ ...shape, points: [] })),
});

/**
 * Kết quả tính trên `before` vẫn nằm đúng nến. Nến cuối có thể còn chạy nên chỉ so giờ. Lùi về hay
 * sang dữ liệu khác thì không nhìn ra từ nến, người gọi phải `forget`.
 */
function continues(before: readonly Bar[], now: readonly Bar[]): boolean {
    const last = before.length - 1;
    const same = (at: number) =>
        before[at]!.time === now[at]!.time && (at === last || before[at]!.close === now[at]!.close);
    return last >= 0 && last < now.length && same(0) && same(Math.max(0, last - 1)) && same(last);
}

/**
 * Engine chỉ đặt dấu theo giá. Dấu không nêu giá lấy đỉnh hay đáy nến; ở thang khác thì lấy đường
 * đầu tiên; không có số nào thì ghim vào mép khung.
 */
function markersOf({ resolved, onPrice }: Built, bars: readonly Bar[]): SeriesMarker[] {
    const line = resolved?.plots[0];
    return (resolved?.shapes ?? []).flatMap(({ shape, location, size, color, points }) =>
        points.map(({ index, price, text }): SeriesMarker => {
            const pinned = location === 'top' || location === 'bottom';
            const below = location === 'belowBar';
            const bar = bars[index];
            const beside = onPrice
                ? below
                    ? bar?.low
                    : location === 'aboveBar'
                      ? bar?.high
                      : bar?.close
                : line?.values[index - shiftOf(line.offset)];
            const at = pinned ? null : (price ?? beside ?? null);
            return {
                index,
                price: at,
                shape,
                size,
                color: color ?? defaultColour(),
                text: text ?? '',
                location: at !== null || pinned ? location : below ? 'bottom' : 'top',
            };
        }),
    );
}

function draw(entry: Built, count: number, bars: readonly Bar[]): void {
    const resolved = entry.resolved;
    if (resolved === null) return;
    if (resolved.shapes.length > 0)
        (entry.plots[0] ?? entry.marks)?.setMarkers(markersOf(entry, bars));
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

/** `ref`: khoảng nến đang vẽ, cho công thức do máy chủ tính; đọc lại ở mỗi lần chạy. */
export function createIndicatorLayer(
    chart: IChart,
    ref: () => BarsRef | null = () => null,
): IndicatorLayer {
    const layerId = ++layers;
    const built = new Map<string, Built>();
    /** Theo id phiên bản; chỉ những chỉ báo người dùng đang hiện và đã tải xong. */
    const runs = new Map<string, UserRun>();
    const asyncListeners = new Set<() => void>();
    /** Tăng mỗi lần đổi host: `rev` của host mới có thể trùng của host cũ. */
    let hostTurn = 0;
    let current: readonly IndicatorInstance[] = [];
    /**
     * Nến của lần `set` hay `recompute` gần nhất: `chart.bars()` chép cả mảng, quá đắt khi rê
     * chuột.
     */
    let bars: readonly Bar[] = [];
    let profileKey = 'null';
    /** Đục một nửa (`#rrggbb80`) như màu mặc định của engine. */
    function styleVolume(colors: IndicatorInstance['colors']): void {
        const half = (chosen: string | undefined, fallback: string) =>
            chosen === undefined ? fallback : chosen + '80';
        const { volume } = themeStyles(chart.theme());
        const now = chart.volumeStyle();
        const upColor = half(colors?.['up'], volume.upColor);
        const downColor = half(colors?.['down'], volume.downColor);
        if (upColor === now.upColor && downColor === now.downColor) return;
        chart.setVolumeStyle({ upColor, downColor });
    }
    const listeners = new Set<(heights: Readonly<Record<string, number>>) => void>();
    /** Tỉ lệ chiều cao đã biết của mỗi khung, để chỉ báo khi người dùng kéo. */
    let known: Record<string, number> = {};
    /** Đang trong `set`: đổi bố cục là của chính lớp, không phải người dùng kéo. */
    let applying = false;
    let settle: ReturnType<typeof setTimeout> | undefined;

    /**
     * Phần chữ ký dựng đọc từ host; `null` với chỉ báo dựng sẵn và chỉ báo ẩn. Có cả trạng thái, vì
     * tải xong hay đổi lý do lỗi không nhất thiết tăng `rev`.
     */
    function hostState(inst: IndicatorInstance) {
        if (inst.hidden === true || !isUserDefId(inst.defId)) return null;
        const info = userInfo(inst.defId);
        return [hostTurn, info.rev, info.state === 'failed' ? info.reason : info.state];
    }

    function build(inst: IndicatorInstance, pane: string, key: string): Built {
        const def = builtinById(inst.defId);
        const empty = {
            inst,
            key,
            pane,
            plots: [],
            levels: [],
            fills: [],
            marks: null,
            looks: looksOf(EMPTY),
            onPrice: false,
            resolved: null,
            height: undefined,
        };
        if (inst.hidden === true || def?.volumeProfile === true) {
            runs.delete(inst.id);
            return { ...empty, ownPane: null };
        }
        if (def?.source === null) {
            chart.addVolumePane();
            return { ...empty, ownPane: VOLUME };
        }
        const ownPane = pane === paneIdOf(inst.id) ? pane : null;
        if (ownPane !== null) chart.addPane(ownPane);
        const entry: Built = { ...empty, ownPane };
        if (isUserDefId(inst.defId)) {
            startRun(inst, inst.defId);
            refreshUser(entry);
        } else apply(entry, resolveInstance(inst, bars));
        return entry;
    }

    /** Công thức và tham số như cũ thì giữ các kết quả đã có. */
    function startRun(inst: IndicatorInstance, defId: UserDefId): void {
        if (userInfo(defId).state !== 'ready') {
            runs.delete(inst.id);
            return;
        }
        const key = JSON.stringify([hostState(inst), effectiveParams(inst)]);
        if (runs.get(inst.id)?.key === key) return;
        const run = { key, asked: 0, settled: 0, bars: [], output: null, failure: null };
        runs.set(inst.id, run);
        ask(inst, defId, run);
    }

    function ask(inst: IndicatorInstance, defId: UserDefId, run: UserRun): void {
        const host = userHost();
        if (host === null || bars.length === 0) return;
        const turn = ++run.asked;
        const ranOn = bars;
        /**
         * Công thức chậm hơn nhịp nến thì lượt nào về cũng đã trễ: vẫn nhận khi nến của nó là phần
         * đầu của nến đang có, nhưng không lùi về lượt cũ hơn.
         */
        const receive = (reply: Ran | Failure) => {
            const entry = built.get(inst.id);
            if (entry === undefined || runs.get(inst.id) !== run || turn <= run.settled) return;
            if (!reply.ok && reply.reason === 'superseded') return;
            if (!continues(ranOn, bars)) return;
            run.settled = turn;
            run.bars = ranOn;
            run.output = reply.ok ? reply.output : null;
            run.failure = reply.ok ? null : reply.reason;
            refreshUser(entry);
            tellAsync();
        };
        const slot = `${layerId}:${inst.id}`;
        host.run(defId, effectiveParams(inst), ranOn, slot, ref()).then(receive, () =>
            receive({ ok: false, reason: 'crashed', diagnostics: [] }),
        );
    }

    /** Kết quả gần nhất, lỗi, hay chỗ trống. */
    function refreshUser(entry: Built): void {
        const { inst } = entry;
        const run = runs.get(inst.id);
        if (run?.output) apply(entry, styled(inst, run.output));
        else if (failureOf(inst) !== null) apply(entry, { ...EMPTY, error: true });
        else apply(entry, blank(resolveSample(inst)), 0);
    }

    function failureOf(inst: IndicatorInstance): FailureReason | null {
        if (inst.hidden === true || !isUserDefId(inst.defId)) return null;
        const run = runs.get(inst.id);
        if (run !== undefined) return run.failure;
        const info = userInfo(inst.defId);
        return info.state === 'failed' ? info.reason : null;
    }

    function pendingOf(inst: IndicatorInstance): boolean {
        if (inst.hidden === true || !isUserDefId(inst.defId)) return false;
        const run = runs.get(inst.id);
        if (run !== undefined) return run.asked > run.settled;
        return userInfo(inst.defId).state === 'loading';
    }

    const tellAsync = () => {
        for (const listener of asyncListeners) listener();
    };

    /** `count`: mức kẻ qua bao nhiêu nến. */
    function apply(entry: Built, resolved: Resolved, count = bars.length): void {
        entry.resolved = resolved;
        // Vào hay ra khỏi lỗi, hay kết quả thật khác lần chạy mẫu: dựng lại series, giữ khung.
        const looks = looksOf(resolved);
        if (looks !== entry.looks) {
            removeSeries(entry);
            addSeries(entry, resolved);
            entry.looks = looks;
        }
        draw(entry, count, bars);
    }

    /** Dựng series trong khung đã có của phiên bản. */
    function addSeries(entry: Built, resolved: Resolved): void {
        const { inst, pane } = entry;
        // Chỉ báo dao động trong khung giá đọc thang riêng ẩn, không ép nến theo 0–100.
        const oscillator = pane === MAIN && placementOf({ ...inst, pane: undefined }) === 'own';
        const where = {
            paneId: pane,
            ...(oscillator ? { ownScale: { group: inst.id, side: 'overlay' as const } } : {}),
        };
        entry.onPrice = pane === MAIN && !oscillator;
        entry.marks =
            resolved.plots.length === 0 && resolved.shapes.length > 0
                ? chart.addLineSeries(where)
                : null;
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
            line.setAxisLabel('level');
            return line;
        });
        entry.fills = resolved.fills.map((fill) =>
            chart.addLineSeries({ ...where, style: { color: fill.color, lineWidth: 1 } }),
        );
    }

    function removeSeries(entry: Built): void {
        for (const series of [...entry.plots, ...entry.levels, ...entry.fills]) series.remove();
        entry.marks?.remove();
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

    const offUserInfo = onUserInfo((defId) => {
        if (defId === null) hostTurn += 1;
        if (
            !current.some((inst) => isUserDefId(inst.defId) && inst.defId === (defId ?? inst.defId))
        )
            return;
        // Đọc lại ngay kể cả khi đang ẩn: host thả chỉ báo mà không ai đọc trong lúc được báo.
        if (defId !== null) userInfo(defId);
        // Chữ ký có trạng thái của host, nên `set` chỉ dựng lại phiên bản có trạng thái đổi.
        set(current);
        tellAsync();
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
                    // Gỡ khung khối lượng là gỡ mọi đường trong đó: Vol MA dựng lại theo Khối
                    // lượng.
                    const host = pane === VOLUME && inst !== volume ? signed(volume) : null;
                    return [
                        inst.id,
                        {
                            inst,
                            pane,
                            key: JSON.stringify([pane, signed(inst), host, hostState(inst)]),
                        },
                    ];
                }),
            );

            for (const [id, entry] of built) {
                if (wanted.get(id)?.key === entry.key) continue;
                teardown(entry);
                built.delete(id);
                if (!wanted.has(id)) runs.delete(id);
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
                    entry = build(inst, pane, key);
                    built.set(inst.id, entry);
                    if (entry.ownPane !== null) touched.push(entry.ownPane);
                }
                entry.inst = inst;
                if (entry.ownPane !== null && (fresh || entry.height !== inst.height)) {
                    // Mới dựng mà không có `height` thì giữ mặc định của `addPane`; bỏ `height` thì
                    // về đúng mặc định đó.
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

    function forget(): void {
        for (const run of runs.values()) {
            run.settled = run.asked;
            run.bars = [];
        }
    }

    function recompute(): void {
        bars = chart.bars();
        // Đổi mã đi qua biểu đồ rỗng; không có nến thì cũng không có gì để chờ.
        if (bars.length === 0) forget();
        for (const entry of built.values()) {
            if (entry.resolved === null) continue;
            const { inst } = entry;
            if (!isUserDefId(inst.defId)) {
                apply(entry, resolveInstance(inst, bars));
                continue;
            }
            const run = runs.get(inst.id);
            if (run === undefined) continue;
            // Sau `forget`, hay nến khác hẳn: đường cũ nằm sai nến hoặc lộ giá sau con trỏ.
            if (!continues(run.bars, bars)) {
                run.output = null;
                run.failure = null;
            }
            ask(inst, inst.defId, run);
            refreshUser(entry);
        }
    }

    // Màu dự phòng theo nền: áp lại kiểu trên kết quả đang có, không chạy lại công thức.
    const offTheme = onTheme(() => {
        for (const entry of built.values()) {
            if (entry.resolved === null) continue;
            if (isUserDefId(entry.inst.defId)) refreshUser(entry);
            else apply(entry, resolveInstance(entry.inst, bars));
        }
    });

    function valuesAt(index: number): readonly IndicatorReading[] {
        return current.map((inst): IndicatorReading => {
            const entry = built.get(inst.id);
            const base = {
                id: inst.id,
                paneId: entry?.pane ?? MAIN,
                hidden: inst.hidden === true,
                error: entry?.resolved?.error === true,
                pending: pendingOf(inst),
                failure: failureOf(inst),
                output: runs.get(inst.id)?.output ?? undefined,
            };
            if (entry?.ownPane === VOLUME && inst.defId === 'volume') {
                const bar = bars[index];
                const style = chart.volumeStyle();
                const color = bar && bar.close < bar.open ? style.downColor : style.upColor;
                return { ...base, values: [{ title: '', color, value: bar?.volume ?? null }] };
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
                            title: plot.title,
                            color: plot.colors?.[at] ?? plot.color,
                            value: plot.values[at] ?? null,
                            plotId: plot.offset < 0 ? undefined : plot.plotId,
                        };
                    }),
            };
        });
    }

    return {
        set,
        recompute,
        forget,
        valuesAt,
        onHeights(cb) {
            listeners.add(cb);
            return () => listeners.delete(cb);
        },
        onAsync(cb) {
            asyncListeners.add(cb);
            return () => asyncListeners.delete(cb);
        },
        dispose() {
            unsubscribe();
            offUserInfo();
            offTheme();
            clearTimeout(settle);
            listeners.clear();
            asyncListeners.clear();
            for (const entry of built.values()) teardown(entry);
            built.clear();
            runs.clear();
            if (profileKey !== 'null') chart.setVolumeProfile(null);
            profileKey = 'null';
            current = [];
        },
    };
}
