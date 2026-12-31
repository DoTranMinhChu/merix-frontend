import { NA, isNA, normalize } from '../runtime/values.js';
import { asLength, type Context, type Implementation } from './context.js';
import { wilder } from './smoothing.js';

/** Nến đầu không có giá đóng cửa trước đó nên chỉ là cao trừ thấp. */
export function trueRange(context: Context): Float64Array {
    const { high, low, close } = context.bars;
    const out = context.allocate();

    for (let i = 0; i < context.length; i += 1) {
        context.step(1);
        const top = high[i] ?? NA;
        const bottom = low[i] ?? NA;
        if (isNA(top) || isNA(bottom)) continue;

        const previous = i === 0 ? NA : (close[i - 1] ?? NA);
        out[i] = isNA(previous)
            ? normalize(top - bottom)
            : normalize(
                  Math.max(top - bottom, Math.abs(top - previous), Math.abs(bottom - previous)),
              );
    }

    return out;
}

/**
 * Directional movement của Wilder: mỗi nến chỉ tính chiều có bước lớn hơn, và chỉ khi bước ấy
 * dương.
 */
function directionalMovement(context: Context): { plus: Float64Array; minus: Float64Array } {
    const { high, low } = context.bars;
    const plus = context.allocate();
    const minus = context.allocate();

    for (let i = 1; i < context.length; i += 1) {
        context.step(1);
        const upMove = (high[i] ?? NA) - (high[i - 1] ?? NA);
        const downMove = (low[i - 1] ?? NA) - (low[i] ?? NA);
        if (isNA(upMove) || isNA(downMove)) continue;

        plus[i] = upMove > downMove && upMove > 0 ? upMove : 0;
        minus[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    }

    // Nến 0 không có nến trước nên là khoảng trống, không phải 0.
    return { plus, minus };
}

interface DirectionalIndex {
    readonly plus: Float64Array;
    readonly minus: Float64Array;
    readonly adx: Float64Array;
}

function directionalIndex(context: Context, length: number | null): DirectionalIndex {
    const plusDI = context.allocate();
    const minusDI = context.allocate();
    const adx = context.allocate();
    if (length === null) return { plus: plusDI, minus: minusDI, adx };

    const { plus, minus } = directionalMovement(context);
    const range = wilder(context, trueRange(context), length);
    const smoothedPlus = wilder(context, plus, length);
    const smoothedMinus = wilder(context, minus, length);

    const dx = context.allocate();
    for (let i = 0; i < context.length; i += 1) {
        context.step(1);
        const atr = range[i] ?? NA;
        const up = smoothedPlus[i] ?? NA;
        const down = smoothedMinus[i] ?? NA;
        if (isNA(atr) || atr === 0 || isNA(up) || isNA(down)) continue;

        const upIndex = normalize((100 * up) / atr);
        const downIndex = normalize((100 * down) / atr);
        plusDI[i] = upIndex;
        minusDI[i] = downIndex;

        const total = upIndex + downIndex;
        if (total === 0) continue;
        dx[i] = normalize((100 * Math.abs(upIndex - downIndex)) / total);
    }

    const smoothedDx = wilder(context, dx, length);
    for (let i = 0; i < context.length; i += 1) adx[i] = smoothedDx[i] ?? NA;

    return { plus: plusDI, minus: minusDI, adx };
}

export const DIRECTIONAL_BUILTINS: Readonly<Record<string, Implementation>> = {
    plusDI: (context, args) => directionalIndex(context, asLength(args[0] ?? null, 14)).plus,
    minusDI: (context, args) => directionalIndex(context, asLength(args[0] ?? null, 14)).minus,
    adx: (context, args) => directionalIndex(context, asLength(args[0] ?? null, 14)).adx,
};
