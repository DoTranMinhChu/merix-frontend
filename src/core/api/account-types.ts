/**
 * Kiểu và logic thuần của tài khoản. Không import `astro:*`.
 *
 * Các hàm kiểm ở đây theo đúng luật của backend (`identity/src/validate.rs`), chỉ để báo sớm trên
 * form; backend vẫn là nơi cưỡng chế.
 */

export const TOKEN_COOKIE = 'merix_at';
export const REFRESH_COOKIE = 'merix_rt';
export const PROFILE_COOKIE = 'merix_me';

export const ACCOUNT_ROLES = ['user', 'moderator', 'admin'] as const;
export type AccountRole = (typeof ACCOUNT_ROLES)[number];

export interface TokenPair {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
}

/** Người đang đăng nhập, theo claim của access token. */
export interface SessionUser {
    id: number;
    email: string;
    roles: string[];
}

export interface Profile {
    handle: string;
    displayName: string;
}

export interface Account extends Profile {
    id: number;
    email: string;
    bio: string;
    role: AccountRole;
    createdAt: string;
}

/** Không kiểm chữ ký: chỉ để giao diện biết ai đang đăng nhập; backend là nơi cưỡng chế. */
export function tokenClaims(token: string): (SessionUser & { exp: number }) | null {
    const claims = decodeJson(token.split('.')[1]) as Record<string, unknown> | null;
    if (!claims) return null;
    const { email, roles, exp } = claims;
    const id = Number(claims.sub);
    if (
        !Number.isInteger(id) ||
        id <= 0 ||
        typeof email !== 'string' ||
        !Array.isArray(roles) ||
        typeof exp !== 'number'
    )
        return null;
    return { id, email, roles: roles.map(String), exp };
}

export function encodeProfile({ handle, displayName }: Profile): string {
    return Buffer.from(JSON.stringify({ handle, displayName })).toString('base64url');
}

export function decodeProfile(raw: string | undefined): Profile | null {
    const value = decodeJson(raw) as Partial<Profile> | null;
    return typeof value?.handle === 'string' && typeof value.displayName === 'string'
        ? { handle: value.handle, displayName: value.displayName }
        : null;
}

function decodeJson(base64url: string | undefined): unknown {
    if (!base64url) return null;
    try {
        return JSON.parse(Buffer.from(base64url, 'base64url').toString());
    } catch {
        return null;
    }
}

const RESERVED = new Set(
    (
        'admin administrator moderator mod merix root system support help api account accounts me ' +
        'u user users settings login logout signin signup register null undefined about library ' +
        'indicator indicators chart asset static www'
    ).split(' '),
);

/** Đúng nguyên văn, cho handle nằm trong địa chỉ; `handleError` thì bỏ khoảng trắng người gõ thừa. */
export const isHandle = (value: string): boolean => /^[a-z][a-z0-9_]{2,23}$/.test(value);

export function handleError(raw: string): 'HANDLE_INVALID' | 'HANDLE_RESERVED' | null {
    const handle = raw.trim().toLowerCase();
    if (!isHandle(handle)) return 'HANDLE_INVALID';
    // Như `kernel/src/text.rs` nhưng không đọc chữ giống nhau (m3rix): được phép nhận thừa, không được từ
    // chối tên mà backend nhận. Tên người và tên hàng trừ theo chữ đã gõ: Quân Trịnh, Ad Minh, Numerix.
    const joined = handle.replaceAll('_', '');
    const staff =
        /(^|_)merix/.test(handle) ||
        /^(merix|moderator)/.test(joined) ||
        (joined.endsWith('merix') && !handle.endsWith('numerix')) ||
        (joined.startsWith('admin') && !/^ad_?minh/.test(handle)) ||
        (joined.startsWith('quantri') && !/^quan_?tri(nh|e)/.test(handle));
    return staff || RESERVED.has(handle) ? 'HANDLE_RESERVED' : null;
}

export function passwordError(
    password: string,
    email: string,
    handle: string,
): 'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_LONG' | 'PASSWORD_SAME_AS_IDENTITY' | null {
    const length = [...password].length;
    if (length < 10) return 'PASSWORD_TOO_SHORT';
    if (length > 128) return 'PASSWORD_TOO_LONG';
    const lower = password.toLowerCase();
    return [email, handle].some((v) => v.trim().toLowerCase() === lower)
        ? 'PASSWORD_SAME_AS_IDENTITY'
        : null;
}

export function displayNameError(
    raw: string,
): 'DISPLAY_NAME_INVALID' | 'DISPLAY_NAME_RESERVED' | null {
    const name = raw.trim();
    const length = [...name].length;
    if (length < 1 || length > 50 || /[\p{Cc}@\uFE6B\uFF20]/u.test(name))
        return 'DISPLAY_NAME_INVALID';
    // Bỏ dấu, dấu câu thành khoảng trắng. Chữ của bảng chữ cái khác và × thì giữ: backend có thể đọc nó là
    // một chữ Latin giống nó, nên nó không ngắt từ.
    const words = name
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}\u00D7]+/gu, ' ')
        .trim();
    // "Quân Trí" là tên người, bỏ dấu thì giống hệt "quản trị".
    const person = /^quân trí(?!\p{L})/u.test(name.normalize('NFC').toLowerCase());
    return /(^| )merix|^admin( |$)/.test(words) ||
        words.replaceAll(' ', '').startsWith('moderator') ||
        (/^quan tri( |$)/.test(words) && !person)
        ? 'DISPLAY_NAME_RESERVED'
        : null;
}
