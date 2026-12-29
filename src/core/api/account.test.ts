/** 200 mà thân sai dạng (trang bảo trì của proxy, thân đứt giữa chừng) là lỗi, không phải dữ liệu. */
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import {
    changePassword,
    getMe,
    refreshTokens,
    resetPassword,
    signIn,
    updateMe,
    verifyEmail,
} from './account';
import { listUsers } from './admin';

const IP = '203.0.113.7';
const caller = { token: 't', clientIp: IP };
const answer = (body: string, status = 200) =>
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(body, { status })),
    );
afterEach(() => vi.unstubAllGlobals());

const PAIR = { accessToken: 'a', refreshToken: 'r', expiresIn: 900 };
const ME = { id: 7, handle: 'anh', displayName: 'Ánh', email: 'a@b.test', role: 'user' };
const USERS = { edges: [{ node: { id: 7 }, cursor: 'c' }], pageInfo: { hasNextPage: false } };

const NOT_JSON = ['<html>bảo trì</html>', '{"accessToken":', 'null', '{}', '[]', '"x"'];
const NOT_A_PAIR = [
    '{"accessToken":"a","refreshToken":"r"}',
    '{"accessToken":"a","refreshToken":"","expiresIn":900}',
    '{"accessToken":1,"refreshToken":"r","expiresIn":900}',
    '{"accessToken":"a","refreshToken":"r","expiresIn":"900"}',
];
const CALLS: [string, () => Promise<{ kind: string }>, object, string[]][] = [
    ['signIn', () => signIn('a@b.test', 'pw', IP), PAIR, NOT_A_PAIR],
    ['verifyEmail', () => verifyEmail('t', 'pw', IP), PAIR, NOT_A_PAIR],
    ['resetPassword', () => resetPassword('t', 'pw', IP), PAIR, NOT_A_PAIR],
    ['refreshTokens', () => refreshTokens('r', IP), PAIR, NOT_A_PAIR],
    ['changePassword', () => changePassword(caller, 'pw', 'pw2'), PAIR, NOT_A_PAIR],
    ['getMe', () => getMe(caller), ME, ['{"handle":"anh"}', '{"displayName":"A","handle":1}']],
    ['updateMe', () => updateMe(caller, { handle: 'anh' }), ME, ['{"handle":"anh"}']],
    [
        'listUsers',
        () => listUsers(new URLSearchParams(), caller),
        USERS,
        [
            '{"edges":[]}',
            '{"pageInfo":{}}',
            '{"edges":[null],"pageInfo":{}}',
            '{"edges":[{}],"pageInfo":{}}',
        ],
    ],
];

it.each(CALLS)('%s', async (_name, call, good, bad) => {
    for (const body of [...NOT_JSON, ...bad]) {
        answer(body);
        expect(await call(), body).toMatchObject({
            kind: 'error',
            status: 502,
            code: 'BAD_GATEWAY',
        });
    }
    answer(JSON.stringify(good));
    expect(await call()).toEqual({ kind: 'ok', data: good });
    // Lỗi thật giữ nguyên mã của nó.
    answer('{"code":"RATE_LIMITED"}', 429);
    expect(await call()).toMatchObject({ kind: 'error', status: 429, code: 'RATE_LIMITED' });
});
