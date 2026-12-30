/** Chiến lược mẫu cho người chưa có công thức nào: một nháp thường, xem và sửa được ở thẻ "Của tôi". */
import type { Locale } from '@core/i18n';
import type { TesterT } from '../../i18n/tester';
import { loadDrafts, newDraft, saveDraft } from '../../indicators/drafts';
import { toolTarget } from './target';
import type { ToolTarget } from './types';

export const exampleSource = (
    t: TesterT,
) => `indicator("${t('tester.example.name')}", overlay = true)

input fast = int(10, title = "${t('tester.example.fast')}", min = 2, max = 60)
input slow = int(30, title = "${t('tester.example.slow')}", min = 5, max = 200)

short = ema(close, fast)
long = ema(close, slow)

plot(short, title = "${t('tester.example.fast')}", color = "#60A5FA")
plot(long, title = "${t('tester.example.slow')}", color = "#F59E0B")

buy(crossover(short, long))
sell(crossunder(short, long))
`;

/** Nháp có đúng mã ấy thì dùng lại. `null`: không lưu được. */
export function openExample(
    t: TesterT,
    locale: Locale,
    storage: Storage | null,
): ToolTarget | null {
    const source = exampleSource(t);
    let draft = loadDrafts(storage).find((each) => each.source === source);
    if (!draft) {
        draft = newDraft({ name: t('tester.example.name'), source });
        if (saveDraft(draft, storage) !== 'saved') return null;
    }
    return toolTarget({ defId: `custom:${draft.id}`, params: {} }, locale);
}
