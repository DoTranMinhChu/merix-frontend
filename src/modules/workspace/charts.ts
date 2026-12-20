import { clientTranslations } from '@core/i18n';

const t = clientTranslations();
export async function getData<T>(
    kind: string,
    params: Record<string, string>,
    signal?: AbortSignal,
): Promise<T> {
    const query = new URLSearchParams({ kind, ...params });
    const response = await fetch(`/api/market?${query}`, {
        signal,
        headers: { Accept: 'application/json' },
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message ?? t('load.failedData'));
    return body as T;
}
export function toast(message: string) {
    const element = document.querySelector<HTMLElement>('#app-toast');
    if (!element) return;
    element.textContent = message;
    element.classList.add('visible');
    setTimeout(() => element.classList.remove('visible'), 3500);
}
