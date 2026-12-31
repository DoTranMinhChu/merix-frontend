/** Thuần, nên phép tính kiểm thử được mà không cần trình duyệt; `TopBar` đo và gọi nó. */

/**
 * Bao nhiêu phần tử đầu của `itemWidths` vừa trong `available` px. Luôn là một đoạn đầu: phần tử
 * nhỏ đứng sau không chen vào chỗ trống mà phần tử lớn để lại, nên thanh và menu "Thêm" là hai nửa
 * của một danh sách.
 */
export function fitItems(itemWidths: readonly number[], available: number): number {
    let used = 0;
    for (let index = 0; index < itemWidths.length; index += 1) {
        used += itemWidths[index]!;
        if (used > available) return index;
    }
    return itemWidths.length;
}

export interface BarInput {
    readonly widths: readonly number[];
    /** Số phần tử đầu luôn ở lại dù hẹp thế nào. */
    readonly pinned: number;
    /** Đã trừ nút "Thêm". */
    readonly available: number;
    /** Dải khung rộng hơn nút "1D ▾" mà nó thay bao nhiêu. Dải chỉ hiện khi mọi phần tử đều vừa. */
    readonly stripExtra: number;
}

export interface BarPlan {
    /** Phần còn lại sang menu "Thêm". */
    readonly shown: number;
    /** Hiện dải khung thay cho nút đơn. */
    readonly strip: boolean;
}

export function planBar(input: BarInput): BarPlan {
    const { widths, pinned, available, stripExtra } = input;
    const shown = Math.max(Math.min(pinned, widths.length), fitItems(widths, available));
    const used = widths.reduce((sum, width) => sum + width, 0);
    return {
        shown,
        strip: shown === widths.length && available - used >= stripExtra,
    };
}
