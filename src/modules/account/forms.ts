/** Đọc và kiểm form tài khoản. Thuần: trang gọi nó rồi mới gọi backend. */
import { displayNameError, handleError, passwordError } from '@core/api/account-types';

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

export function readReset(form: FormData) {
    const password = text(form, 'password');
    // Trang đặt lại không biết email hay tên người dùng: phần trùng do backend kiểm.
    const length = passwordError(password, '', '') as
        'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_LONG' | null;
    const error =
        length ?? (password === text(form, 'confirm') ? null : 'account.passwordMismatch');
    return { password, error };
}

/** Nút gửi của các form tài khoản. */
export const SUBMIT_CLASS =
    'w-full bg-[var(--color-up)] text-[var(--color-surface)] font-semibold rounded px-3 py-2 text-sm';
export const LINK_CLASS = 'text-[var(--color-accent)] underline';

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
