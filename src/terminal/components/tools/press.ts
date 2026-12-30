/** Bấm đúp ở Windows đặt được tới 900 mili giây. */
const DOUBLE_PRESS = 900;
/** Nửa sau của một cú bấm đúp vào nút mở bảng tới trong khoảng này; bấm có chủ ý thì lâu hơn. */
const JUST_SHOWN = 300;

/**
 * Bấm đúp vào một nút là một lần bấm. Không chỉ đọc `detail`: bấm nút mở bảng rồi bấm ngay một nút hiện
 * ra ở đúng chỗ ấy cũng là `detail = 2`, mà nút này chưa nhận nửa đầu nào. Gọi lúc dựng nút.
 */
export function onePress(run: () => void): (event: MouseEvent) => void {
    const shown = performance.now();
    let last = -Infinity;
    return ({ detail, timeStamp }) => {
        const again =
            detail > 1 && (timeStamp - last < DOUBLE_PRESS || timeStamp - shown < JUST_SHOWN);
        last = timeStamp;
        if (!again) run();
    };
}
