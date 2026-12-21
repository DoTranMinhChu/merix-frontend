/**
 * Ngăn "Thêm" của điện thoại: một trang phủ màn hình phía trên thanh thẻ. Dựa trên
 * broker_intelligence `components/Sheet.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, bản gọn chỉ
 * có ✕, Esc và nút Back của điện thoại (không vuốt, không nhốt Tab vì thanh thẻ vẫn dùng được).
 *
 * Mở thì đẩy một mục lịch sử `{ merixSheet: SHEET }` để Back đóng ngăn thay vì rời trang. Đóng theo
 * lối khác (✕, Esc, sang thẻ khác) thì trả lại mục đó bằng `history.back()`, nhưng chỉ khi đỉnh
 * lịch sử đúng là mục của ngăn: mở đóng bao nhiêu lần cũng không chồng mục lịch sử.
 */
import { createEffect, on, onCleanup, Show, type JSX } from 'solid-js';
import type { TerminalT } from '../i18n';
import { Icon } from './icons';

// Dấu riêng của lần tải trang này: mục `merixSheet` còn sót từ lần tải trước (tải lại khi ngăn đang
// mở, quay lại không qua bfcache) không phải của ngăn. Không cần khó đoán nên không dùng
// `crypto.randomUUID` (chỉ có ở ngữ cảnh an toàn).
const SHEET = Math.random().toString(36).slice(2);
const isSheet = (state: unknown) =>
    (state as { merixSheet?: unknown } | null)?.merixSheet === SHEET;

export function MoreDrawer(props: {
    open: boolean;
    onClose(): void;
    t: TerminalT;
    children: JSX.Element;
}): JSX.Element {
    let panel: HTMLDivElement | undefined;
    createEffect(
        on(
            () => props.open,
            (open) => {
                if (!open) return;
                if (!isSheet(history.state)) history.pushState({ merixSheet: SHEET }, '');
                const onPop = () => props.onClose();
                // Esc đã có người nhận (ô tìm, menu, ô tên đặt `defaultPrevented`) thì để yên.
                const onKey = (event: KeyboardEvent) => {
                    if (event.key !== 'Escape' || event.defaultPrevented) return;
                    event.preventDefault();
                    props.onClose();
                };
                window.addEventListener('popstate', onPop);
                document.addEventListener('keydown', onKey);
                panel?.focus();
                onCleanup(() => {
                    window.removeEventListener('popstate', onPop);
                    document.removeEventListener('keydown', onKey);
                    // Đóng bằng Back thì trình duyệt đã bỏ mục này; đỉnh không còn là của ngăn.
                    if (isSheet(history.state)) history.back();
                });
            },
        ),
    );

    return (
        <Show when={props.open}>
            <div
                ref={(el) => (panel = el)}
                class="phone-page more-drawer"
                role="dialog"
                aria-label={props.t('phone.tab.more')}
                tabIndex={-1}
            >
                <div class="drawer-bar">
                    <span class="drawer-title">{props.t('phone.tab.more')}</span>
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
