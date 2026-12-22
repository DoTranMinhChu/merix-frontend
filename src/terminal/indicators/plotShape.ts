// Chép nguyên từ broker_intelligence `frontend/src/indicators/plot-shape.ts` ở commit `750b1eb`
// (chỉ đổi đường import sang `@merix/*`).
import type { PlotShape } from '@merix/chart';
import type { PlotKind } from '@merix/formula';

/**
 * A plot kind to the shape the engine draws.
 *
 * `candles` has no engine equivalent — four series as OHLC needs a renderer
 * of its own — so it falls back to a line and the legend states the kind.
 *
 * `none` is computed and available in the data window but deliberately not
 * drawn, so it maps to nothing rather than to a line.
 */
export const SHAPE_FOR: Record<PlotKind, PlotShape | 'line' | 'area' | null> = {
    line: 'line',
    stepLine: 'stepLine',
    histogram: 'histogram',
    columns: 'columns',
    area: 'area',
    dots: 'dots',
    cross: 'cross',
    candles: 'line',
    none: null,
};
