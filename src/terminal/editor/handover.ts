/**
 * Công thức đưa từ trình soạn sang bảng khác còn là thứ đang ở đó không. Host chỉ giữ bản chạy được gần
 * nhất của `custom:preview`, nên không biết trình soạn đã mở công thức khác hay đang có lỗi.
 */
import { createSignal } from 'solid-js';
import type { Workbench } from '../formula/protocol';

/** Còn lại khi trình soạn đóng: bảng kia vẫn mở được mà không có nó. */
const [typed, setTyped] = createSignal<{ source: string; faulty: boolean } | null>(null);

/** Trình soạn gọi mỗi khi mã đổi hay kiểm xong. */
export const noteTyped = (source: string, faulty: boolean) => setTyped({ source, faulty });

/**
 * `source` là `ToolTarget.source`; không có thì công thức không từ trình soạn. So mã chứ không so `rev`:
 * mở lại trình soạn là nạp lại đúng mã ấy với `rev` mới. `held` là thứ host sắp chạy, hỏi ngay trước
 * khi chạy: mã vừa gõ lại như cũ thì host còn giữ bản kia tới lần kiểm kế tiếp.
 */
export function handedProblem(
    source: string | undefined,
    held?: Awaited<ReturnType<Workbench['serverTarget']>> | null,
): 'edited' | 'broken' | null {
    if (source === undefined) return null;
    const now = typed();
    if (now?.faulty) return 'broken';
    const target = held && 'target' in held ? held.target : null;
    const other = target !== null && 'source' in target && target.source !== source;
    // Trang vừa tải lại (đăng nhập để lưu cảnh báo) mà chưa mở trình soạn: chưa có gì khác để so.
    return (now !== null && now.source !== source) || other ? 'edited' : null;
}
