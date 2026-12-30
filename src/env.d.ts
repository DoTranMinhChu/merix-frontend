/// <reference types="astro/client" />

declare namespace App {
    interface Locals {
        /**
         * Locale của request, do `middleware.ts` giải (ADR-035).
         *
         * Mọi trang lấy từ đây chứ không tự giải lại: một trang giải khác các trang còn lại là
         * một trang hiển thị sai ngôn ngữ, và đó là loại lỗi không ai để ý cho tới khi người
         * dùng báo.
         */
        locale: import('@core/i18n').Locale;
        /** Nền của trang, từ cookie `merix_theme`; layout ghi vào `<html data-theme>`. */
        theme: import('@modules/workspace/themeToggle').Theme;
        /**
         * Token CSRF của request, chỉ có dưới `/admin` và `/account` (xem `middleware.ts`). Form
         * POST chèn nó vào trường ẩn `_csrf` qua `CsrfField.astro`.
         */
        csrfToken?: string;
        /** Người đang đăng nhập; `null` khi chưa, và trên `/api/market`, `/healthz`. */
        user: import('@core/api/account-types').SessionUser | null;
        /**
         * Có phiên nhưng không hỏi được backend (quá hạn chờ, 429, 5xx): `user` là `null` mà không
         * có nghĩa là đã đăng xuất. Trang ghi `data-session="unknown"`, proxy trả 503 thay cho 401.
         */
        sessionUnknown?: boolean;
        /** Tên để hiện, từ cookie `merix_me`; chỉ có khi đã đăng nhập. */
        profile: import('@core/api/account-types').Profile | null;
    }
}
