import { describe, expect, it } from 'vitest';
import {
    decodeProfile,
    displayNameError,
    encodeProfile,
    handleError,
    passwordError,
    tokenClaims,
} from './account-types';

const jwt = (payload: unknown) =>
    `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`;

describe('tokenClaims', () => {
    const claims = { sub: '7', email: 'a@b.test', roles: ['admin'], exp: 2000000000 };

    it('đọc sub, email, roles, exp', () => {
        expect(tokenClaims(jwt(claims))).toEqual({
            id: 7,
            email: 'a@b.test',
            roles: ['admin'],
            exp: 2000000000,
        });
    });

    it.each([
        ['chuỗi rác', 'rac'],
        ['không phải JSON', 'a.b.c'],
        ['thiếu exp', jwt({ ...claims, exp: undefined })],
        ['sub không phải số', jwt({ ...claims, sub: 'abc' })],
        ['roles không phải mảng', jwt({ ...claims, roles: 'admin' })],
        ['null', jwt(null)],
    ])('%s thì null', (_name, token) => {
        expect(tokenClaims(token)).toBeNull();
    });
});

describe('profile cookie', () => {
    it('profile round trips Vietnamese names', () => {
        const p = { handle: 'anh_nt', displayName: 'Nguyễn Thị Ánh' };
        const raw = encodeProfile(p);
        expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(decodeProfile(raw)).toEqual(p);
    });

    it.each([undefined, '', '%%%', 'bm90IGpzb24', encodeProfile({} as never)])(
        'chuỗi bị sửa (%s) thì null',
        (raw) => {
            expect(decodeProfile(raw)).toBeNull();
        },
    );
});

// Cùng bảng ca với `handle_rules` và `password_email_and_name_rules` của backend.
describe('validators', () => {
    it.each(['ab', '1abc', 'tên', 'a'.repeat(25)])('handle %s không hợp lệ', (h) => {
        expect(handleError(h)).toBe('HANDLE_INVALID');
    });
    it.each([
        'admin',
        'Merix',
        'hotro_merix',
        'admin_vn',
        'moderator1',
        'quantri',
        'quantrivien',
        'quantri_vn',
        'quan_tri',
        'quantri_nhom',
        'quantri_exchange',
        'quantri3',
        'me_rix',
        'merix_hotro',
        'hotromerix',
        'hotro_me_rix',
        'hotro_merixvn',
        'admin_h',
        'moderator_an',
    ])('handle %s được giữ chỗ', (h) => {
        expect(handleError(h)).toBe('HANDLE_RESERVED');
    });
    it.each([
        ' Ab_c ',
        'badminton',
        'mod_an',
        'nguoi_quantri',
        'quantrinh99',
        'quan_trinh',
        'quantrieu',
        'quan_trieu',
        'adminh',
        'ad_minh99',
        'numerix',
        'numerix_vn',
    ])('handle %s được nhận', (h) => {
        expect(handleError(h)).toBeNull();
    });

    it('mật khẩu', () => {
        const check = (pw: string) => passwordError(pw, ' Foo_long@X.COM ', 'Handle_dai_10');
        expect(check('123456789')).toBe('PASSWORD_TOO_SHORT');
        expect(check('x'.repeat(129))).toBe('PASSWORD_TOO_LONG');
        expect(check('foo_long@x.com')).toBe('PASSWORD_SAME_AS_IDENTITY');
        expect(check('HANDLE_DAI_10')).toBe('PASSWORD_SAME_AS_IDENTITY');
        expect(check('mot mat khau dai')).toBeNull();
        // Đếm ký tự, không đếm đơn vị UTF-16.
        expect(check('😀'.repeat(9))).toBe('PASSWORD_TOO_SHORT');
    });

    it.each(['', '   ', 'n'.repeat(51), 'a\u0007', 'Lan (@admin)', '\uFF20a', '\uFE6Ba'])(
        'tên %j không hợp lệ',
        (name) => {
            expect(displayNameError(name)).toBe('DISPLAY_NAME_INVALID');
        },
    );
    it.each([
        'Hỗ trợ MERIX',
        'Mérix',
        'Quản trị',
        'Quản trị viên',
        'quan tri vien',
        'Quân Trí MERIX',
        '«Quản-Trị» sàn',
        'MERIX-Support',
        'hotro merix',
        'Quan Tri',
        'Quân Trị',
        '\uFF2D\uFF25\uFF32\uFF29\uFF38',
        'Admin Lan',
        ' moderator ',
    ])('tên %j trông như của ban quản trị', (name) => {
        expect(displayNameError(name)).toBe('DISPLAY_NAME_RESERVED');
    });
    it.each([
        ' Ánh ',
        'Lan Admin',
        'Quản Trọng',
        'Quân Trịnh',
        'Quân Triệu',
        // е Kirin: backend đọc là "quan trie", không phải "quan tri".
        'Quan Tri\u0435',
        'Quân Trí',
        'Quân Trí, CFA',
        'QUÂN TRÍ 99',
        'Ad Minh',
        'A.Đ. Minh',
        'Homer IX',
        'Numerix',
        'Hà Quản Trị',
        // Backend đọc × là x.
        '\u00D7merix',
        'Qua\u0302n Tri\u0301 Lê',
    ])('tên %j hợp lệ', (name) => {
        expect(displayNameError(name)).toBeNull();
    });
});
