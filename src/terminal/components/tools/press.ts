/** Bấm đúp ở Windows đặt được tới 900 mili giây. */
const DOUBLE_PRESS = 900;

/**
 * Bấm đúp vào một nút là một lần bấm. Không chỉ đọc `detail`: bấm nút mở bảng rồi bấm ngay một nút hiện
 * ra ở đúng chỗ ấy cũng là `detail = 2`, mà nút này chưa nhận nửa đầu nào.
 */
export function onePress(run: () => void): (event: MouseEvent) => void {
    let last = -Infinity;
    return ({ detail, timeStamp }) => {
        const again = detail > 1 && timeStamp - last < DOUBLE_PRESS;
        last = timeStamp;
        if (!again) run();
    };
}
