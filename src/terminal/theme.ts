/**
 * Nền đang mở (`data-theme` trên `<html>`, thiếu là tối) và lúc người dùng đổi nền (`merix:theme`).
 * Hàm trả về của `onTheme` thôi nghe.
 */
import type { ChartTheme } from '@merix/chart';

export const currentTheme = (): ChartTheme =>
    document.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark';

export function onTheme(tell: (theme: ChartTheme) => void): () => void {
    const heard = () => tell(currentTheme());
    document.addEventListener('merix:theme', heard);
    return () => document.removeEventListener('merix:theme', heard);
}
