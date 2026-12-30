import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { communityCatalog, communityT, type CommunityKey } from './community';
import { communityError, communityErrors } from './community-errors';
import { DIACRITIC, hardcodedLines } from './hardcoded';

const { vi, en } = communityCatalog;
const keys = Object.keys(vi) as CommunityKey[];
const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** Mọi mã trong bảng lỗi của "Hợp đồng API". */
const CONTRACT = [
    'COMMENT_INVALID',
    'LINKS_NOT_ALLOWED',
    'TOO_MANY_LINKS',
    'LINK_BLOCKED',
    'DUPLICATE_COMMENT',
    'THREAD_FULL',
    'ACCOUNT_TOO_NEW',
    'OWN_INDICATOR',
    'OWN_ACCOUNT',
    'REPLY_NOT_PINNABLE',
    'BIO_INVALID',
    'CANNOT_MODERATE_STAFF',
    'CANNOT_MODERATE_SELF',
    'CASE_CHANGED',
    'AUTHOR_NOT_FOUND',
    'AUTHOR_LOCKED',
];
/** Mã do proxy và trình duyệt tự đặt. */
const OWN = ['ACCOUNT_MISMATCH', 'NETWORK', 'REQUEST_TOO_LARGE', 'BAD_GATEWAY', 'UNAUTHORIZED'];

describe('community catalog', () => {
    it('both languages have the same keys and variables', () => {
        expect(Object.keys(en).sort()).toEqual([...keys].sort());
        for (const key of keys) {
            expect(vi[key].trim(), key).toBeTruthy();
            expect(names(en[key]), key).toEqual(names(vi[key]));
        }
    });

    it('english has no Vietnamese letters', () => {
        expect(keys.filter((key) => DIACRITIC.test(en[key]))).toEqual([]);
    });

    it('nothing is left untranslated', () => {
        // Câu chỉ gồm biến thì giống nhau ở hai ngôn ngữ.
        const words = (text: string) => /\p{L}/u.test(text.replace(/\{\w+\}/g, ''));
        expect(keys.filter((key) => en[key] === vi[key] && words(vi[key]))).toEqual([]);
    });

    it('every error code of the contract has a message', () => {
        for (const code of [...CONTRACT, ...OWN]) {
            expect(Object.keys(communityErrors.vi), code).toContain(`error.${code}`);
            for (const locale of ['vi', 'en'] as const)
                expect(communityError(locale, code)).toBe(
                    communityCatalog[locale][`error.${code}` as CommunityKey],
                );
        }
    });

    it('the sentences the plan fixed are word for word', () => {
        const fixed: [CommunityKey, string, string][] = [
            [
                'error.LINK_BLOCKED',
                'Bình luận có liên kết MERIX không cho đăng. Hãy bỏ địa chỉ đó rồi gửi lại.',
                'The comment contains a link that MERIX does not allow. Remove it and send it again.',
            ],
            [
                'error.ACCOUNT_TOO_NEW',
                'Tài khoản mới gửi được 5 bình luận trong ngày đầu. Hãy thử lại sau.',
                'New accounts can post 5 comments on their first day. Please try again later.',
            ],
            ['comment.hidden', 'Bình luận không còn hiển thị.', 'This comment is no longer shown.'],
            [
                'report.sent',
                'Đã gửi báo cáo. Người kiểm duyệt sẽ xem.',
                'Report sent. A moderator will look at it.',
            ],
        ];
        for (const [key, viText, enText] of fixed) {
            expect(communityT('vi')(key)).toBe(viText);
            expect(communityT('en')(key)).toBe(enText);
        }
    });

    it('variables are put in as they are, once', () => {
        const t = communityT('en');
        expect(t('notice.FOLLOW.many', { name: '$& {n}', n: 3 })).toBe(
            '$& {n} and 3 more started following you.',
        );
        // Thiếu biến thì giữ chỗ trống: chuông điền số ở trình duyệt.
        expect(t('bell.unread')).toContain('{n}');
    });
});

describe('communityError', () => {
    it('a limit says how long to wait', () => {
        expect(communityError('vi', 'RATE_LIMITED', 61)).toContain('sau 2 phút');
        expect(communityError('en', 'RATE_LIMITED', 10)).toContain('in 1 min');
        expect(communityError('en', 'RATE_LIMITED', 3 * 3600 - 5)).toContain('in 3 h');
        expect(communityError('vi', 'RATE_LIMITED')).not.toMatch(/[{}]/);
    });

    it('other codes come from the common catalog, unknown ones say so', () => {
        expect(communityError('vi', 'TIMEOUT')).toContain('quá chậm');
        expect(communityError('vi', 'SOMETHING_NEW')).toBe('Đã có lỗi xảy ra.');
        expect(communityError('en', 'FORECAST_NOT_READY')).toBe(
            communityError('en', 'SOMETHING_NEW'),
        );
        expect(communityError('vi', 'constructor')).toBe('Đã có lỗi xảy ra.');
    });
});

describe('hard-coded text', () => {
    it('src/community has none', () => {
        const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../community');
        const files = readdirSync(dir)
            .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
            .map((name) => ({ path: name, src: readFileSync(join(dir, name), 'utf8') }));
        expect(files.length).toBeGreaterThan(3);
        expect(hardcodedLines(files)).toEqual([]);
    });
});
