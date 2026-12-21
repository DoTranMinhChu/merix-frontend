// Dựa trên broker_intelligence `frontend/src/workspace/link.ts` (`750b1eb`); đã sửa: khoảng thời gian gửi theo `Bar.time` (epoch ms), không theo chỉ số nến, vì hai ô khác mã có số nến khác nhau.
/**
 * What one chart tells the others.
 *
 * The crosshair and the visible range are not workspace state. They change
 * sixty times a second while a reader moves the pointer, and routing them
 * through React would re-render four charts per frame to move one line.
 *
 * So they go through a bus instead: whoever moves publishes, whoever is
 * listening applies, and nothing re-renders. The workspace still owns the
 * *switches* — this only carries the values while they are on.
 */

export interface LinkedCrosshair {
    /** Which chart moved, so it does not act on its own message. */
    readonly source: number;
    /** The bar under the pointer, or null when the pointer left. */
    readonly time: number | null;
}

export interface LinkedRange {
    readonly source: number;
    /** `Bar.time` (epoch ms) của mép trái, không phải chỉ số nến. */
    readonly from: number;
    /** `Bar.time` (epoch ms) của mép phải. */
    readonly to: number;
}

type Listener<T> = (message: T) => void;

export class ChartLink {
    readonly #crosshair = new Set<Listener<LinkedCrosshair>>();
    readonly #range = new Set<Listener<LinkedRange>>();

    onCrosshair(listener: Listener<LinkedCrosshair>): () => void {
        this.#crosshair.add(listener);
        return () => this.#crosshair.delete(listener);
    }

    publishCrosshair(message: LinkedCrosshair): void {
        for (const listener of this.#crosshair) listener(message);
    }

    onRange(listener: Listener<LinkedRange>): () => void {
        this.#range.add(listener);
        return () => this.#range.delete(listener);
    }

    publishRange(message: LinkedRange): void {
        for (const listener of this.#range) listener(message);
    }
}
