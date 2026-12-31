import { isNA, normalize } from '../runtime/values.js';
import { at, map1, map2, type Implementation } from './context.js';

/** `map1`/`map2` giữ khoảng trống và chuẩn hoá kết quả: `sqrt(-1)`, `log(0)` ra khoảng trống. */
export const MATH_BUILTINS: Readonly<Record<string, Implementation>> = {
    abs: (context, args) => map1(context, args[0] ?? null, Math.abs),
    sqrt: (context, args) => map1(context, args[0] ?? null, Math.sqrt),
    log: (context, args) => map1(context, args[0] ?? null, Math.log),
    log10: (context, args) => map1(context, args[0] ?? null, Math.log10),
    sign: (context, args) => map1(context, args[0] ?? null, Math.sign),
    exp: (context, args) => map1(context, args[0] ?? null, Math.exp),
    round: (context, args) => map1(context, args[0] ?? null, Math.round),
    floor: (context, args) => map1(context, args[0] ?? null, Math.floor),
    ceil: (context, args) => map1(context, args[0] ?? null, Math.ceil),

    max: (context, args) => map2(context, args[0] ?? null, args[1] ?? null, Math.max),
    min: (context, args) => map2(context, args[0] ?? null, args[1] ?? null, Math.min),
    pow: (context, args) => map2(context, args[0] ?? null, args[1] ?? null, Math.pow),

    clamp: (context, args) => {
        const out = context.allocate();
        for (let i = 0; i < context.length; i += 1) {
            const value = at(args[0] ?? null, i);
            const lower = at(args[1] ?? null, i);
            const upper = at(args[2] ?? null, i);
            if (isNA(value) || isNA(lower) || isNA(upper)) continue;
            out[i] = normalize(Math.min(Math.max(value, lower), upper));
        }
        return out;
    },
};
