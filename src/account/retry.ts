/** Như đồng bộ tài khoản: lượt làm mới phiên có thể xong ngay sau khi request bị từ chối. */
const AUTH_RETRY_MS = 500;

/** Proxy từ chối vì phiên đã hết, hay vì lượt làm mới phiên chưa xong. */
const REFUSED = ['UNAUTHORIZED', 'SESSION_UNKNOWN'];

/**
 * Gửi lại một lần khi proxy từ chối vì phiên: server chưa làm gì nên request ghi cũng an toàn. Vẫn chưa
 * rõ phiên thì với người dùng đó là không tới được máy chủ.
 */
export async function retryExpired<R extends { ok: true } | { ok: false; code: string }>(
    send: () => Promise<R>,
): Promise<R> {
    const first = await send();
    if (first.ok || !REFUSED.includes(first.code)) return first;
    await new Promise((ok) => setTimeout(ok, AUTH_RETRY_MS));
    const last = await send();
    return !last.ok && last.code === 'SESSION_UNKNOWN'
        ? { ...last, code: 'BACKEND_UNREACHABLE' }
        : last;
}
