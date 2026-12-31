/** Giá trị của `data-submit-once` là chữ trên nút lúc chờ. */

/** Dài hơn hạn chờ của SSR (15 s): bấm Dừng không huỷ lượt đang chạy ở máy chủ. */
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
