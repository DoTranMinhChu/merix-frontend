/** Nền đang mở cho các phần Solid: đọc trong JSX hay memo thì vẽ lại khi người dùng đổi nền. */
import { inkOn, themeStyles, type ChartTheme } from '@merix/chart';
import { createSignal } from 'solid-js';
import { currentTheme, onTheme } from './theme';

const [heard, hear] = createSignal(undefined, { equals: false });
onTheme(() => hear());

export function theme(): ChartTheme {
    heard();
    return currentTheme();
}

/** Màu của một đường như biểu đồ vẽ nó trên nền đang mở: đường trắng ở nền sáng thành xám. */
export const drawnColour = (colour: string): string =>
    inkOn(colour, themeStyles(theme()).background);
