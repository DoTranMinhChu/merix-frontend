const symbol = document.querySelector<HTMLInputElement>('#preview-symbol');
symbol?.addEventListener('focus', () => symbol.select());
symbol?.addEventListener('change', () => symbol.form?.requestSubmit());
