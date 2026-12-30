import { describe, expect, it } from 'vitest';
import { errorFields, focusField, isToken, readReset, readSignUp, withNext } from './forms';

function form(fields: Record<string, string>): FormData {
    const data = new FormData();
    for (const [k, v] of Object.entries(fields)) data.set(k, v);
    return data;
}

const valid = {
    email: ' A@B.test ',
    handle: ' Anh_NT ',
    displayName: ' Nguyễn Ánh ',
    password: '  mat khau dai  ',
    locale: 'en',
};

describe('readSignUp', () => {
    it('readSignUp keeps the password untouched and lowercases the handle', () => {
        expect(readSignUp(form(valid))).toEqual({
            values: {
                email: 'A@B.test',
                handle: 'anh_nt',
                displayName: 'Nguyễn Ánh',
                password: '  mat khau dai  ',
                locale: 'en',
            },
            error: null,
        });
    });

    it('readSignUp reports the first invalid field', () => {
        const bad = { email: 'x', handle: '1', displayName: ' ', password: 'ngan' };
        const error = (fix: Partial<typeof valid>) => readSignUp(form({ ...bad, ...fix })).error;
        expect(error({})).toBe('EMAIL_INVALID');
        expect(error({ email: valid.email })).toBe('HANDLE_INVALID');
        expect(error({ email: valid.email, handle: 'admin' })).toBe('HANDLE_RESERVED');
        expect(error({ email: valid.email, handle: 'anh' })).toBe('DISPLAY_NAME_INVALID');
        const staff = error({ email: valid.email, handle: 'anh', displayName: 'Quản trị' });
        expect(errorFields(staff)).toEqual(['displayName']);
        expect(error({ email: valid.email, handle: 'anh', displayName: 'A' })).toBe(
            'PASSWORD_TOO_SHORT',
        );
    });
});

describe('readReset', () => {
    it('readReset reports a mismatch', () => {
        const read = (password: string, confirm: string) =>
            readReset(form({ password, confirm })).error;
        expect(read('mat khau dai', 'mat khau dai ')).toBe('account.passwordMismatch');
        expect(read('ngan', 'ngan')).toBe('PASSWORD_TOO_SHORT');
        expect(read('x'.repeat(129), 'x'.repeat(129))).toBe('PASSWORD_TOO_LONG');
        expect(readReset(form({ password: ' mat khau dai', confirm: ' mat khau dai' }))).toEqual({
            password: ' mat khau dai',
            error: null,
        });
    });
});

describe('focusField', () => {
    const order = ['email', 'handle', 'password'];
    it('ô lỗi đầu tiên, nếu không thì ô trống đầu tiên', () => {
        expect(focusField(order, ['handle'], { email: 'a@b.c', handle: 'x' })).toBe('handle');
        expect(focusField(order, ['email', 'password'], {})).toBe('email');
        expect(focusField(order, [], { email: 'a@b.c' })).toBe('handle');
        expect(focusField(order, [], {})).toBe('email');
    });
});

describe('withNext', () => {
    it('mang next sang trang khác khi có', () => {
        expect(withNext('/account/sign-up', null)).toBe('/account/sign-up');
        expect(withNext('/account/sign-up', '/asset/FPT?a=1')).toBe(
            '/account/sign-up?next=%2Fasset%2FFPT%3Fa%3D1',
        );
    });
});

describe('token và lỗi theo ô', () => {
    it('token là đúng 64 ký tự hex thường', () => {
        expect(isToken('a1'.repeat(32))).toBe(true);
        for (const bad of ['zz', 'A1'.repeat(32), 'a'.repeat(65), ''])
            expect(isToken(bad)).toBe(false);
    });

    it('mỗi mã lỗi trỏ vào đúng ô', () => {
        expect(errorFields('LOGIN_FAILED')).toEqual(['email', 'password']);
        expect(errorFields('HANDLE_TAKEN')).toEqual(['handle']);
        expect(errorFields('account.passwordMismatch')).toEqual(['confirm']);
        expect(errorFields('RATE_LIMITED')).toEqual([]);
        expect(errorFields(null)).toEqual([]);
    });
});
