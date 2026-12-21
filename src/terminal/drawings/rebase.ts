/**
 * Tính lại giá của hình vẽ khi giá điều chỉnh của mã được tính lại (cổ tức, phát hành thêm): neo
 * nằm trong một đoạn phiên bị tính lại thì nhân hệ số của đoạn, để hình vẫn bám đúng nến.
 */
import type { Drawing } from '@merix/chart';
import { sessionTime } from '@merix/market';

const DAY_MS = 86_400_000;

/** Một đoạn thời gian (epoch ms) mà giá đã nhân `factor`. */
export interface AdjustmentSegment {
    readonly from: number;
    /** Loại trừ: nửa đêm giờ Việt Nam sau phiên cuối của đoạn. */
    readonly to: number;
    readonly factor: number;
}

/** Đổi đoạn của API sang epoch ms; hệ số hay ngày hỏng thì ném lỗi, để không nhân sai hình. */
export function toSegments(
    items: readonly { from: string; to: string; factor: number }[],
): AdjustmentSegment[] {
    return items.map((item) => {
        const segment = {
            from: sessionTime(item.from),
            to: sessionTime(item.to) + DAY_MS,
            factor: item.factor,
        };
        if (
            !Number.isFinite(segment.from) ||
            !Number.isFinite(segment.to) ||
            !Number.isFinite(segment.factor) ||
            segment.factor <= 0
        )
            throw new Error(`Bad adjustment segment ${JSON.stringify(item)}`);
        return segment;
    });
}

/** Tích hệ số của mọi đoạn chứa `time`: hai lần tính lại chồng nhau cho hệ số tích. */
function factorAt(segments: readonly AdjustmentSegment[], time: number): number {
    let factor = 1;
    for (const s of segments) if (time >= s.from && time < s.to) factor *= s.factor;
    return factor;
}

/**
 * Nhân giá từng neo theo đoạn chứa nó; neo ngoài mọi đoạn giữ nguyên. Nến mẫu (`pattern`) theo
 * neo đầu. Id, kiểu, chữ, mức Fibonacci (tỷ lệ, không phải giá) không đổi.
 */
export function rebaseDrawings(
    drawings: readonly Drawing[],
    segments: readonly AdjustmentSegment[],
): Drawing[] {
    return drawings.map((drawing) => {
        const anchors = drawing.anchors.map((a) => ({
            time: a.time,
            price: a.price * factorAt(segments, a.time),
        }));
        if (!drawing.pattern) return { ...drawing, anchors };
        const f = factorAt(segments, drawing.anchors[0]?.time ?? NaN);
        const pattern = drawing.pattern.map((b) => ({
            open: b.open * f,
            high: b.high * f,
            low: b.low * f,
            close: b.close * f,
        }));
        return { ...drawing, anchors, pattern };
    });
}
