/** Nền đang mở (`data-theme` trên `<html>`, thiếu là tối) và lúc người dùng đổi nền (`merix:theme`). */
import type { ChartTheme } from '@merix/chart';

export const currentTheme = (): ChartTheme =>
    document.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark';

export function onTheme(tell: (theme: ChartTheme) => void, signal: AbortSignal): void {
    document.addEventListener('merix:theme', () => tell(currentTheme()), { signal });
}
