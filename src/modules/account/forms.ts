/** Đọc và kiểm form tài khoản. Thuần: trang gọi nó rồi mới gọi backend. */
import { displayNameError, handleError, passwordError } from '@core/api/account-types';
import { loginUrl } from '@core/api/session';
import { localePath, type Locale } from '@core/i18n';

export type ErrorCode =
    | 'EMAIL_INVALID'
    | NonNullable<ReturnType<typeof handleError | typeof passwordError | typeof displayNameError>>;

const text = (form: FormData, name: string) => String(form.get(name) ?? '');

/** Cùng hình dạng với `normalize_email` của backend. */
const EMAIL = /^[^\s@]+@[^\s@]*\.[^\s@]*$/;

export function readSignUp(form: FormData) {
    const values = {
        email: text(form, 'email').trim(),
        handle: text(form, 'handle').trim().toLowerCase(),
        displayName: text(form, 'displayName').trim(),
        password: text(form, 'password'),
        locale: text(form, 'locale'),
    };
    const error: ErrorCode | null =
        (EMAIL.test(values.email) ? null : 'EMAIL_INVALID') ??
        handleError(values.handle) ??
        displayNameError(values.displayName) ??
        passwordError(values.password, values.email, values.handle);
    return { values, error };
}

/**
 * Hồ sơ vừa gõ (`typed`), hồ sơ lúc form được mở (`was`, các ô ẩn `was.*`) và phần đã đổi (`patch`).
 * So với lúc mở, không so với hồ sơ hiện tại: một tab cũ không được ghi đè chỗ người dùng không sửa.
 */
export function readProfile(form: FormData) {
    const read = (prefix: string) => ({
        handle: text(form, `${prefix}handle`).trim().toLowerCase(),
        displayName: text(form, `${prefix}displayName`).trim(),
        // Form gửi mỗi chỗ xuống dòng thành hai ký tự, còn giới hạn 300 đếm một.
        bio: text(form, `${prefix}bio`).replaceAll('\r\n', '\n').trim(),
    });
    const typed = read('');
    const was = read('was.');
    const patch: Partial<typeof typed> = {};
    for (const name of ['handle', 'displayName', 'bio'] as const)
        if (typed[name] !== was[name]) patch[name] = typed[name];
    return { typed, was, patch };
}

export function readReset(form: FormData) {
    const password = text(form, 'password');
    // Trang đặt lại không biết email hay tên người dùng: phần trùng do backend kiểm.
    const length = passwordError(password, '', '') as
        'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_LONG' | null;
    const error =
        length ?? (password === text(form, 'confirm') ? null : 'account.passwordMismatch');
    return { password, error };
}

/** Ô nhận con trỏ: ô lỗi đầu tiên, nếu không thì ô trống đầu tiên. */
export function focusField(
    order: string[],
    invalid: string[],
    values: Record<string, string>,
): string {
    return (
        order.find((name) => invalid.includes(name)) ??
        order.find((name) => !values[name]) ??
        order[0]
    );
}

/** Liên kết giữa các trang tài khoản giữ `next`; trang đích tự kiểm nó. */
export function withNext(href: string, next: string | null): string {
    return next ? `${href}?next=${encodeURIComponent(next)}` : href;
}

/**
 * Liên kết đăng nhập của khung trang, quay lại đúng trang đang xem. Trang tài khoản chỉ giữ `next`
 * sẵn có: địa chỉ của trang xác minh và đặt lại mang token.
 */
export function signInUrl(url: URL, locale: Locale): string {
    return /^(\/en)?\/account(\/|$)/.test(url.pathname)
        ? withNext(localePath(locale, '/account/sign-in'), url.searchParams.get('next'))
        : loginUrl(url, locale);
}

/** Token trong liên kết của thư: 64 ký tự hex. */
export function isToken(value: string): boolean {
    return /^[0-9a-f]{64}$/.test(value);
}

const FIELDS: Record<string, string[]> = {
    LOGIN_FAILED: ['email', 'password'],
    EMAIL_INVALID: ['email'],
    HANDLE_INVALID: ['handle'],
    HANDLE_RESERVED: ['handle'],
    HANDLE_TAKEN: ['handle'],
    DISPLAY_NAME_INVALID: ['displayName'],
    DISPLAY_NAME_RESERVED: ['displayName'],
    BIO_INVALID: ['bio'],
    PASSWORD_TOO_SHORT: ['password'],
    PASSWORD_TOO_LONG: ['password'],
    PASSWORD_SAME_AS_IDENTITY: ['password'],
    PASSWORD_WRONG: ['password'],
    'account.passwordMismatch': ['confirm'],
};

/** Ô nhập mà một mã lỗi nói tới; lỗi chung (giới hạn tần suất, mất kết nối) không thuộc ô nào. */
export function errorFields(code: string | null): string[] {
    return (code && FIELDS[code]) || [];
}
