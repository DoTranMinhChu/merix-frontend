/**
 * Tính lại giá của hình vẽ khi giá điều chỉnh của mã được tính lại (cổ tức, phát hành thêm): neo
 * nằm trong một đoạn phiên bị tính lại thì nhân hệ số của đoạn, để hình vẫn bám đúng nến.
 */
import type { Drawing } from '@merix/chart';
import { sessionTime } from '@merix/market';

const DAY_MS = 86_400_000;
/** Giờ Việt Nam là UTC+7; `sessionTime` là nửa đêm giờ Việt Nam. */
const VN_OFFSET_MS = 7 * 3_600_000;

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

/**
 * Hệ số của mốc `time`: tích hệ số của mọi đoạn chứa phiên của nó (hai lần tính lại chồng nhau cho
 * hệ số tích).
 *
 * - Ngày thường là một phiên. Phiên ngoài mọi đoạn, dù nằm giữa hai đoạn hay sau đoạn cuối, là phiên
 *   backend coi như không đổi giá: `adjustment_segments` bỏ phiên có |f − 1| < 0,0005 và cắt đoạn ở
 *   đó, còn phiên không bị tính lại thì không có trong danh sách. Hệ số là 1.
 * - Thứ Bảy, Chủ Nhật không có phiên: mốc ở đó theo phiên thứ Sáu trước nó, như giá hiệu lực.
 *
 * shortcut: ngày lễ rơi vào ngày thường bị coi như một phiên không đổi giá, nên mốc vào ngày lễ nằm
 * giữa hai đoạn kề nhau nhận 1 thay vì hệ số của đoạn trước; nâng cấp khi client có lịch phiên.
 */
function factorAt(segments: readonly AdjustmentSegment[], time: number): number {
    const weekday = new Date(time + VN_OFFSET_MS).getUTCDay();
    const session = time - (weekday === 6 ? 1 : weekday === 0 ? 2 : 0) * DAY_MS;
    let factor = 1;
    for (const s of segments) if (session >= s.from && session < s.to) factor *= s.factor;
    return factor;
}

/**
 * Nhân giá từng neo theo hệ số của phiên của nó (`factorAt`). Nến mẫu (`pattern`) theo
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
