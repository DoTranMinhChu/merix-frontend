/**
 * `data-theme` trên `<html>` (thiếu là tối) và sự kiện `merix:theme`. Hàm trả về của `onTheme` thôi
 * nghe.
 */
import { themeStyles, type ChartTheme } from '@merix/chart';

export const currentTheme = (): ChartTheme =>
    globalThis.document?.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark';

/** Màu dự phòng khi công thức không nêu màu. */
export const defaultColour = (): string => themeStyles(currentTheme()).line.color;

export function onTheme(tell: (theme: ChartTheme) => void): () => void {
    const heard = () => tell(currentTheme());
    globalThis.document?.addEventListener('merix:theme', heard);
    return () => document.removeEventListener('merix:theme', heard);
}
