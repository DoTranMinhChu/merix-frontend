/**
 * Form có `data-submit-once`: bỏ lần gửi thứ hai (bấm đúp, Enter hai lần) khi lần đầu còn đang chạy.
 * Giá trị của thuộc tính là chữ trên nút lúc chờ.
 */

/**
 * Dài hơn mọi câu trả lời của SSR (đọc mã 15 s, đọc sổ 8 s). Bấm Dừng không huỷ lượt đọc ở máy chủ,
 * nên nút chỉ bấm lại được sau hạn này.
 */
const WAIT_MS = 30_000;

document.addEventListener('submit', (event) => {
    const form = event.target as HTMLFormElement;
    if (!form.matches('form[data-submit-once]')) return;
    if (form.querySelector('[aria-busy]')) return event.preventDefault();
    const button =
        (event.submitter as HTMLButtonElement | null) ??
        form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const label = button.textContent;
    // Không `disabled`: nút đang có tiêu điểm.
    button.setAttribute('aria-busy', 'true');
    button.textContent = form.dataset.submitOnce || label;
    setTimeout(() => {
        button.removeAttribute('aria-busy');
        button.textContent = label;
    }, WAIT_MS);
});
