/**
 * Chỉ báo nhanh của trang mã: mỗi chỉ báo là một công thức trong danh mục chép từ
 * broker_intelligence, chạy bằng `@merix/formula` rồi vẽ lên engine `@merix/chart`.
 *
 * Cách nối kết quả công thức với engine theo `panes/engine-plan.ts` và `indicators/resolve.ts`
 * của broker_intelligence: plot là line series, mức (hline) là đường phẳng có nhãn trục,
 * fill là dải `setBand`.
 */
import type { Bar, IChart, LinePoint } from '@merix/chart';
import { compile, run, type RunOutcome } from '@merix/formula';
import { BOLLINGER, emaFormula, rsiFormula, smaFormula } from './catalogue';

export type QuickId = 'ma20' | 'ma50' | 'ma200' | 'ema20' | 'bbands' | 'rsi14' | 'volume';

export const QUICK_INDICATORS: readonly {
    id: QuickId;
    short: string;
    source: string;
    placement: 'main' | 'own';
}[] = [
    { id: 'ma20', short: 'MA20', source: smaFormula(20, '#60A5FA'), placement: 'main' },
    { id: 'ma50', short: 'MA50', source: smaFormula(50, '#A78BFA'), placement: 'main' },
    { id: 'ma200', short: 'MA200', source: smaFormula(200, '#F472B6'), placement: 'main' },
    { id: 'ema20', short: 'EMA20', source: emaFormula(20, '#FBBF24'), placement: 'main' },
    { id: 'bbands', short: 'BB', source: BOLLINGER, placement: 'main' },
    { id: 'rsi14', short: 'RSI14', source: rsiFormula(14, '#22C7E5'), placement: 'own' },
    // Không có công thức: engine tự vẽ khối lượng bằng `addVolumePane`. Không có tên ngắn: chữ
    // hiện ra là `chart.volume` của catalog, vì "khối lượng" phải dịch.
    { id: 'volume', short: '', source: '', placement: 'own' },
];

/** Màu dự phòng khi công thức không nêu màu (màu nhấn của MERIX). */
const FALLBACK_COLOR = '#3d8bfd';
/** Pane mà `addVolumePane` của engine tạo ra. */
const VOLUME_PANE = 'volume';

const programs = new Map<QuickId, NonNullable<ReturnType<typeof compile>['program']>>();

function programOf(id: QuickId) {
    let program = programs.get(id);
    if (program === undefined) {
        const entry = QUICK_INDICATORS.find((each) => each.id === id)!;
        const compiled = compile(entry.source);
        // Danh mục cố định trong mã: biên dịch lỗi là lỗi lập trình, không phải lỗi người dùng.
        if (compiled.program === null) throw new Error(`Quick indicator ${id} does not compile`);
        program = compiled.program;
        programs.set(id, program);
    }
    return program;
}

export function computeQuick(id: QuickId, bars: readonly Bar[]): RunOutcome {
    const out = run(programOf(id), {
        bars: {
            open: bars.map((b) => b.open),
            high: bars.map((b) => b.high),
            low: bars.map((b) => b.low),
            close: bars.map((b) => b.close),
            volume: bars.map((b) => b.volume ?? 0),
        },
    });
    // Công thức cố định trong mã nên chẩn đoán là lỗi của ta; người xem không đọc được nó.
    if (out.diagnostics.length > 0) console.warn(`Quick indicator ${id}:`, out.diagnostics);
    return out;
}

/** Dãy giá trị theo chỉ số nến thành điểm của engine; null vẫn là khoảng trống. */
const toPoints = (values: readonly (number | null)[]): LinePoint[] =>
    values.map((value, index) => ({ index, value }));

/** Giá trị của một chỉ báo tại một nến, kèm màu đường của nó, cho chú giải. */
export type QuickValue = { color: string; value: number | null };

export function mountQuick(
    chart: IChart,
    id: QuickId,
    bars: readonly Bar[],
): {
    update(bars: readonly Bar[]): void;
    remove(): void;
    valuesAt(index: number): readonly QuickValue[];
} {
    if (id === 'volume') {
        chart.addVolumePane();
        let held = bars;
        return {
            // Engine đọc khối lượng thẳng từ nến; chỉ giữ nến để chú giải đọc lại.
            update: (next) => void (held = next),
            remove: () => chart.removePane(VOLUME_PANE),
            valuesAt: (index) => {
                const bar = held[index];
                const style = chart.volumeStyle();
                return [
                    {
                        color: bar && bar.close < bar.open ? style.downColor : style.upColor,
                        value: bar?.volume ?? null,
                    },
                ];
            },
        };
    }

    const own = QUICK_INDICATORS.find((each) => each.id === id)!.placement === 'own';
    const paneId = `quick-${id}`;
    if (own) chart.addPane(paneId);
    const where = own ? { paneId } : {};

    const first = computeQuick(id, bars);
    // shortcut: mọi plot vẽ thành đường thường vì danh mục nhanh chỉ có đường; thêm ánh xạ
    // `plot.kind` (histogram, dots…) khi cho phép công thức tuỳ ý.
    const plots = first.plots.map((plot) =>
        chart.addLineSeries({
            ...where,
            style: {
                color: plot.style.color ?? FALLBACK_COLOR,
                ...(plot.style.width === null ? {} : { lineWidth: plot.style.width }),
            },
        }),
    );
    const levels = first.levels.map((level) => {
        const line = chart.addLineSeries({
            ...where,
            style: {
                color: level.style.color ?? FALLBACK_COLOR,
                lineWidth: 1,
                dash: level.style.lineStyle ?? 'solid',
            },
        });
        // Mức đọc trên trục, bằng màu của nó, như broker_intelligence.
        line.setAxisLabel('level');
        return line;
    });
    const fills = first.fills.map((fill) =>
        chart.addLineSeries({
            ...where,
            style: { color: fill.color ?? FALLBACK_COLOR, lineWidth: 1 },
        }),
    );

    const draw = (out: RunOutcome, count: number) => {
        out.plots.forEach((plot, i) => plots[i]?.setPoints(toPoints(plot.values)));
        // `addPriceLine` của engine chỉ vẽ ở pane giá, nên mức là đường phẳng trong pane chỉ báo.
        out.levels.forEach((level, i) =>
            levels[i]?.setPoints(
                Array.from({ length: count }, (_, index) => ({ index, value: level.level })),
            ),
        );
        out.fills.forEach((fill, i) =>
            fills[i]?.setBand(toPoints(fill.lower), toPoints(fill.upper), fill.opacity ?? 0.15),
        );
    };
    draw(first, bars.length);
    let last = first;

    return {
        update: (next) => {
            last = computeQuick(id, next);
            draw(last, next.length);
        },
        valuesAt: (index) =>
            last.plots.map((plot) => ({
                color: plot.style.color ?? FALLBACK_COLOR,
                value: plot.values[index] ?? null,
            })),
        remove: () => {
            for (const line of [...plots, ...levels, ...fills]) line.remove();
            if (own) chart.removePane(paneId);
        },
    };
}
