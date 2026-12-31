/** Đọc thân dạng chữ, đếm byte khi đang đọc: request chunked không khai độ dài. `null` là vượt trần. */
export async function readTextLimited(request: Request, maxBytes: number): Promise<string | null> {
    if (Number(request.headers.get('content-length')) > maxBytes) return null;
    if (!request.body) return '';
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return text + decoder.decode();
        size += value.byteLength;
        if (size > maxBytes) {
            // Không `await`: với bản `clone()`, promise này chỉ xong khi nhánh kia cũng bị huỷ.
            void reader.cancel();
            return null;
        }
        text += decoder.decode(value, { stream: true });
    }
}
