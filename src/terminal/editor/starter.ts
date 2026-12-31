import type { Locale } from '@core/i18n';
import { editorT } from '../i18n/editor';

const starter = (locale: Locale) => {
    const t = editorT(locale);
    return `indicator("${t('starter.name')}", overlay = true)

input length = int(20, title = "${t('starter.length')}")

average = ema(close, length)

plot(average, title = "EMA", color = "#60A5FA")
plotShape(crossover(close, average), "triangleUp")
`;
};

/** Theo ngôn ngữ của trang. */
export const STARTERS: Readonly<Record<Locale, string>> = {
    vi: starter('vi'),
    en: starter('en'),
};
