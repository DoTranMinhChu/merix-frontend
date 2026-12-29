/** Như đồng bộ tài khoản: lượt làm mới phiên có thể xong ngay sau khi request bị từ chối. */
const AUTH_RETRY_MS = 500;

/** Gửi lại một lần khi phiên đã hết (`UNAUTHORIZED`): server chưa làm gì nên request ghi cũng an toàn. */
export async function retryExpired<R extends { ok: true } | { ok: false; code: string }>(
    send: () => Promise<R>,
): Promise<R> {
    const first = await send();
    if (first.ok || first.code !== 'UNAUTHORIZED') return first;
    await new Promise((ok) => setTimeout(ok, AUTH_RETRY_MS));
    return send();
}
