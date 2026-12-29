/**
 * Client SSR của tài khoản. Mỗi lời gọi mang `clientIp` để backend giới hạn theo từng người dùng.
 */
import { request, type FetchState } from './client';
import type { Account, Profile, TokenPair } from './account-types';

export * from './account-types';

/** Người gọi một endpoint cần đăng nhập: token của phiên và IP trình duyệt. */
export interface Caller {
    token: string;
    clientIp: string;
}

export interface SignUpInput {
    email: string;
    password: string;
    handle: string;
    displayName: string;
    locale: string;
}

const auth = <T>(path: string, body: unknown, clientIp: string) =>
    request<T>(`/api/v1/auth/${path}`, { body, clientIp, timeoutMs: 10000 });

export function signUp(input: SignUpInput, clientIp: string) {
    return auth<unknown>('signup', input, clientIp);
}

/** Mọi 401 thành một mã: backend cố ý không nói sai email hay sai mật khẩu. */
export async function signIn(
    email: string,
    password: string,
    clientIp: string,
): Promise<FetchState<TokenPair>> {
    const res = await auth<TokenPair>('login', { email, password }, clientIp);
    return res.kind === 'error' && res.status === 401 ? { ...res, code: 'LOGIN_FAILED' } : res;
}

export function verifyEmail(token: string, password: string, clientIp: string) {
    return auth<TokenPair>('verify-email', { token, password }, clientIp);
}

export function resendVerification(email: string, clientIp: string) {
    return auth<unknown>('resend-verification', { email }, clientIp);
}

export function forgotPassword(email: string, clientIp: string) {
    return auth<unknown>('forgot-password', { email }, clientIp);
}

export function resetPassword(token: string, newPassword: string, clientIp: string) {
    return auth<TokenPair>('reset-password', { token, newPassword }, clientIp);
}

export function refreshTokens(refreshToken: string, clientIp: string) {
    return auth<TokenPair>('refresh', { refreshToken }, clientIp);
}

export function signOutBackend(refreshToken: string, clientIp: string) {
    return auth<unknown>('logout', { refreshToken }, clientIp);
}

export function getMe(caller: Caller) {
    return request<Account>('/api/v1/me', caller);
}

export function updateMe(caller: Caller, patch: Partial<Profile>) {
    return request<Account>('/api/v1/me', { ...caller, method: 'PATCH', body: patch });
}

export function changePassword(caller: Caller, currentPassword: string, newPassword: string) {
    return request<TokenPair>('/api/v1/me/password', {
        ...caller,
        body: { currentPassword, newPassword },
    });
}
