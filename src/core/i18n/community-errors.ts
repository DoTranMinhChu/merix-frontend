/**
 * Phần chữ cộng đồng mà trình duyệt cũng cần: câu lỗi của `src/community/social.ts`. Mọi chữ còn lại ở
 * `community.ts`, chỉ máy chủ dùng (`page.test.ts` kiểm).
 */
import { errorMessage, useTranslations, type Locale } from './index';

const vi = {
    'signIn.link': 'Đăng nhập ở thẻ mới, rồi gửi lại',
    'error.UNAUTHORIZED': 'Bạn cần đăng nhập để làm việc này.',
    'error.ACCOUNT_MISMATCH':
        'Bạn đã đăng nhập hoặc đổi tài khoản ở một thẻ khác. Tải lại trang rồi làm lại.',
    'error.NETWORK': 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.',
    'error.BAD_GATEWAY': 'Máy chủ trả lời không đúng. Tải lại trang rồi thử lại.',
    'error.REQUEST_TOO_LARGE': 'Nội dung quá dài. Hãy rút gọn rồi gửi lại.',
    'error.RATE_LIMITED': 'Bạn thao tác quá nhiều lần. Hãy thử lại sau ít phút.',
    'error.RATE_LIMITED.minutes': 'Bạn thao tác quá nhiều lần. Hãy thử lại sau {n} phút.',
    'error.RATE_LIMITED.hours': 'Bạn thao tác quá nhiều lần. Hãy thử lại sau {n} giờ.',
    'error.NOT_FOUND': 'Nội dung này không còn nữa. Hãy tải lại trang.',

    'error.COMMENT_INVALID':
        'Bình luận cần từ 1 đến 2.000 ký tự và không có ký tự ẩn. Hãy sửa rồi gửi lại.',
    'error.LINKS_NOT_ALLOWED':
        'Tài khoản mới chưa gửi được liên kết trong 24 giờ đầu. Hãy bỏ liên kết rồi gửi lại.',
    'error.TOO_MANY_LINKS': 'Mỗi bình luận có tối đa 2 liên kết. Hãy bỏ bớt rồi gửi lại.',
    'error.LINK_BLOCKED':
        'Bình luận có liên kết MERIX không cho đăng. Hãy bỏ địa chỉ đó rồi gửi lại.',
    'error.DUPLICATE_COMMENT':
        'Nội dung này đã được gửi trong 24 giờ qua. Hãy viết khác đi nếu vẫn muốn gửi.',
    'error.THREAD_FULL': 'Chuỗi này đã đủ 200 trả lời. Hãy viết một bình luận mới.',
    'error.ACCOUNT_TOO_NEW': 'Tài khoản mới gửi được 5 bình luận trong ngày đầu. Hãy thử lại sau.',
    'error.OWN_INDICATOR': 'Bạn không thể thích hay báo cáo nội dung của chính mình.',
    'error.OWN_ACCOUNT': 'Bạn không thể theo dõi hay báo cáo chính mình.',
    'error.REPLY_NOT_PINNABLE': 'Chỉ ghim được bình luận gốc, không ghim được câu trả lời.',
    'error.BIO_INVALID':
        'Tiểu sử dài tối đa 300 ký tự, không có liên kết, ký tự ẩn hay địa chỉ trang bị chặn.',
    'error.CANNOT_MODERATE_STAFF': 'Chỉ quản trị viên quyết định được về người trong ban quản trị.',
    'error.CANNOT_MODERATE_SELF': 'Bạn không quyết định được về nội dung của chính mình.',
    'error.LOCKED_BY_ADMIN':
        'Quản trị viên đã khoá tài khoản này, nên chỉ quản trị viên mở khoá được.',
    'error.HIDDEN_BY_ADMIN':
        'Quản trị viên đã ẩn nội dung này, nên chỉ quản trị viên khôi phục được.',
    'error.CASE_CHANGED':
        'Người khác vừa quyết định vụ này, hoặc vừa khoá hay mở khoá tài khoản. Xem trạng thái mới ' +
        'rồi quyết định lại nếu cần.',
    'error.AUTHOR_NOT_FOUND': 'Không tìm thấy tác giả này.',
    'error.AUTHOR_LOCKED': 'Trang của tác giả này không còn hiển thị.',
    'error.INDICATOR_NOT_FOUND': 'Không tìm thấy chỉ báo này.',
    'error.INDICATOR_REMOVED': 'Chỉ báo này đã bị gỡ khỏi MERIX.',
};

export type CommunityErrorKey = keyof typeof vi;

const en: Record<CommunityErrorKey, string> = {
    'signIn.link': 'Sign in in a new tab, then send again',
    'error.UNAUTHORIZED': 'You need to sign in to do this.',
    'error.ACCOUNT_MISMATCH':
        'You signed in or switched accounts in another tab. Reload the page and try again.',
    'error.NETWORK': 'Cannot reach the server. Check your connection and try again.',
    'error.BAD_GATEWAY': 'The server gave a wrong answer. Reload the page and try again.',
    'error.REQUEST_TOO_LARGE': 'This is too long. Shorten it and send it again.',
    'error.RATE_LIMITED': 'You have done this too many times. Try again in a few minutes.',
    'error.RATE_LIMITED.minutes': 'You have done this too many times. Try again in {n} min.',
    'error.RATE_LIMITED.hours': 'You have done this too many times. Try again in {n} h.',
    'error.NOT_FOUND': 'This is no longer here. Reload the page.',

    'error.COMMENT_INVALID':
        'A comment needs 1 to 2,000 characters and no hidden characters. Edit it and send it again.',
    'error.LINKS_NOT_ALLOWED':
        'New accounts cannot send links in their first 24 hours. Remove the link and send it again.',
    'error.TOO_MANY_LINKS': 'A comment can have at most 2 links. Remove some and send it again.',
    'error.LINK_BLOCKED':
        'The comment contains a link that MERIX does not allow. Remove it and send it again.',
    'error.DUPLICATE_COMMENT':
        'This text was already sent in the last 24 hours. Write it differently to send it.',
    'error.THREAD_FULL': 'This thread already has 200 replies. Write a new comment instead.',
    'error.ACCOUNT_TOO_NEW':
        'New accounts can post 5 comments on their first day. Please try again later.',
    'error.OWN_INDICATOR': 'You cannot like or report your own content.',
    'error.OWN_ACCOUNT': 'You cannot follow or report yourself.',
    'error.REPLY_NOT_PINNABLE': 'Only a top comment can be pinned, not a reply.',
    'error.BIO_INVALID':
        'A bio has at most 300 characters, with no links, hidden characters or blocked sites.',
    'error.CANNOT_MODERATE_STAFF': 'Only an administrator can decide about staff members.',
    'error.CANNOT_MODERATE_SELF': 'You cannot decide about your own content.',
    'error.LOCKED_BY_ADMIN':
        'An administrator locked this account, so only an administrator can unlock it.',
    'error.HIDDEN_BY_ADMIN': 'An administrator hid this, so only an administrator can restore it.',
    'error.CASE_CHANGED':
        'Someone else has just decided this case, or locked or unlocked the account. Check its new ' +
        'state, then decide again if needed.',
    'error.AUTHOR_NOT_FOUND': 'Author not found.',
    'error.AUTHOR_LOCKED': 'This author page is no longer shown.',
    'error.INDICATOR_NOT_FOUND': 'Indicator not found.',
    'error.INDICATOR_REMOVED': 'This indicator has been removed from MERIX.',
};

export const communityErrors: Record<Locale, Record<CommunityErrorKey, string>> = { vi, en };

/** Thay `{tên}` bằng giá trị, một lượt: chữ của người dùng không bị đọc như mẫu. Thiếu thì giữ nguyên. */
export function fill(text: string, vars: Record<string, string | number> = {}): string {
    return text.replace(/\{(\w+)\}/g, (hole, name: string) => String(vars[name] ?? hole));
}

/** `retryAfter`: số giây phải chờ. Mã không có ở đây thì lấy câu của catalog chung. */
export function communityError(locale: Locale, code: string, retryAfter = 0): string {
    const texts = communityErrors[locale];
    if (code === 'RATE_LIMITED' && retryAfter > 0) {
        const minutes = Math.ceil(retryAfter / 60);
        return minutes < 60
            ? fill(texts['error.RATE_LIMITED.minutes'], { n: minutes })
            : fill(texts['error.RATE_LIMITED.hours'], { n: Math.ceil(minutes / 60) });
    }
    const key = `error.${code}`;
    return Object.hasOwn(texts, key)
        ? texts[key as CommunityErrorKey]
        : errorMessage(useTranslations(locale), { code });
}
