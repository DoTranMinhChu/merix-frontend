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
        /**
         * Token CSRF của request, chỉ có dưới `/admin` (xem `middleware.ts`). Form POST chèn nó
         * vào trường ẩn `_csrf` qua `CsrfField.astro`.
         */
        csrfToken?: string;
    }
}
