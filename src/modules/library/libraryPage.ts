/** `/library`: chọn mã khác cho các hình là vẽ lại ngay. Không có JS thì Enter hay nút "Tìm". */
const symbol = document.querySelector<HTMLInputElement>('#preview-symbol');
symbol?.addEventListener('focus', () => symbol.select());
symbol?.addEventListener('change', () => symbol.form?.requestSubmit());
