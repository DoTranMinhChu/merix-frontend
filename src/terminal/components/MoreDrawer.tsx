/**
 * Ngăn kéo của điện thoại ("Thêm", bảng công cụ vẽ): một trang phủ màn hình phía trên thanh thẻ.
 * Dựa trên broker_intelligence `components/Sheet.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, bản
 * gọn chỉ có ✕, Esc và nút Back của điện thoại (không vuốt, không nhốt Tab vì thanh thẻ vẫn dùng
 * được).
 *
 * Mở thì đẩy một mục lịch sử `{ merixSheet: SHEET }` để Back đóng ngăn thay vì rời trang. Đóng theo
 * lối khác (✕, Esc, sang thẻ khác) thì trả lại mục đó bằng `history.back()`, nhưng chỉ khi đỉnh
 * lịch sử đúng là mục của ngăn: mở đóng bao nhiêu lần cũng không chồng mục lịch sử. Bảng thuộc tính
 * dạng tấm của điện thoại dùng cùng cơ chế (`closeOnBack`).
 */
import { createEffect, createMemo, on, onCleanup, Show, type JSX } from 'solid-js';
import type { TerminalT } from '../i18n';
import { Icon } from './icons';

// Dấu riêng của lần tải trang này: mục `merixSheet` còn sót từ lần tải trước (tải lại khi ngăn đang
// mở, quay lại không qua bfcache) không phải của ngăn. Không cần khó đoán nên không dùng
// `crypto.randomUUID` (chỉ có ở ngữ cảnh an toàn).
const SHEET = Math.random().toString(36).slice(2);
const isSheet = (state: unknown) =>
    (state as { merixSheet?: unknown } | null)?.merixSheet === SHEET;
// Số tấm đang mở trên trang: các tấm dùng chung một mục lịch sử. Tấm này đóng để tấm kia mở (bảng
// thuộc tính và hộp cài đặt chỉ báo thay nhau) thì mục đó được giữ cho tấm mới.
let openSheets = 0;
// Đã hẹn trả mục lịch sử ở vi tác vụ: nhiều tấm cùng đóng một lượt chỉ lùi một lần (`back()` bất
// đồng bộ, lần hai sẽ rời trang).
let returning = false;

/** Khi `open()` đúng: Back của điện thoại gọi `onClose` thay vì rời trang (gọi trong component). */
export function closeOnBack(open: () => boolean, onClose: () => void): void {
    // Chỉ chạy lại khi đóng/mở đổi: `open` có thể đọc tín hiệu khác (hình của bảng thuộc tính), và
    // một lần chạy lại thừa gọi `history.back()` (bất đồng bộ) rồi `popstate` muộn đóng ngăn mới.
    const isOpenNow = createMemo(open);
    createEffect(
        on(isOpenNow, (isOpen) => {
            if (!isOpen) return;
            if (openSheets === 0 && !isSheet(history.state)) {
                try {
                    history.pushState({ merixSheet: SHEET }, '');
                } catch {
                    // Safari giới hạn tần suất, `SecurityError`: không có mục lịch sử, Back rời
                    // trang; tấm vẫn đóng được bằng ✕ và Esc, và khi đóng không lùi lịch sử.
                }
            }
            openSheets++;
            const onPop = () => onClose();
            window.addEventListener('popstate', onPop);
            onCleanup(() => {
                window.removeEventListener('popstate', onPop);
                openSheets--;
                // Chờ hết lượt cập nhật: tấm khác mở ngay sau (thay chỗ tấm này) thì nhận lại mục
                // lịch sử. Gọi `back()` ngay thì `popstate` muộn của nó đóng luôn tấm mới.
                // Đóng bằng Back thì trình duyệt đã bỏ mục này; đỉnh không còn là của ngăn.
                if (returning) return;
                returning = true;
                queueMicrotask(() => {
                    returning = false;
                    if (openSheets === 0 && isSheet(history.state)) history.back();
                });
            });
        }),
    );
}

export function MoreDrawer(props: {
    open: boolean;
    onClose(): void;
    t: TerminalT;
    /** Tên của ngăn; mặc định là "Thêm". */
    label?: string;
    children: JSX.Element;
}): JSX.Element {
    let panel: HTMLDivElement | undefined;
    const label = () => props.label ?? props.t('phone.tab.more');
    closeOnBack(
        () => props.open,
        () => props.onClose(),
    );
    createEffect(
        on(
            () => props.open,
            (open) => {
                if (!open) return;
                // Esc đã có người nhận (ô tìm, menu, ô tên đặt `defaultPrevented`) thì để yên.
                const onKey = (event: KeyboardEvent) => {
                    if (event.key !== 'Escape' || event.defaultPrevented) return;
                    event.preventDefault();
                    props.onClose();
                };
                document.addEventListener('keydown', onKey);
                panel?.focus();
                onCleanup(() => document.removeEventListener('keydown', onKey));
            },
        ),
    );

    return (
        <Show when={props.open}>
            <div
                ref={(el) => (panel = el)}
                class="phone-page more-drawer"
                role="dialog"
                aria-label={label()}
                tabIndex={-1}
            >
                <div class="drawer-bar">
                    <span class="drawer-title">{label()}</span>
                    <button
                        type="button"
                        class="drawer-close"
                        title={props.t('phone.back')}
                        aria-label={props.t('phone.back')}
                        onClick={() => props.onClose()}
                    >
                        <Icon name="close" />
                    </button>
                </div>
                <div class="phone-more-list">{props.children}</div>
            </div>
        </Show>
    );
}
