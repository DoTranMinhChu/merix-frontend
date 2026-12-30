// Chép từ broker_intelligence `frontend/src/ide/IndicatorIDE.tsx` (`750b1eb`); hai thứ tiếng là của MERIX.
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

/** Công thức mở đầu của một bản nháp mới, theo ngôn ngữ của trang. */
export const STARTERS: Readonly<Record<Locale, string>> = {
    vi: starter('vi'),
    en: starter('en'),
};
