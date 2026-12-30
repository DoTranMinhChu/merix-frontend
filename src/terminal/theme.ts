/**
 * Nền đang mở (`data-theme` trên `<html>`, thiếu hay không có trang là tối) và lúc người dùng đổi nền (`merix:theme`).
 * Hàm trả về của `onTheme` thôi nghe.
 */
import { themeStyles, type ChartTheme } from '@merix/chart';

export const currentTheme = (): ChartTheme =>
    globalThis.document?.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark';

/** Màu dự phòng khi công thức không nêu màu: màu nhấn của nền đang mở. */
export const defaultColour = (): string => themeStyles(currentTheme()).line.color;

export function onTheme(tell: (theme: ChartTheme) => void): () => void {
    const heard = () => tell(currentTheme());
    globalThis.document?.addEventListener('merix:theme', heard);
    return () => document.removeEventListener('merix:theme', heard);
}
