/** Vốn và chi phí, dùng chung cho kiểm thử và dò tham số, nhớ ở trình duyệt. Người dùng gõ phần trăm. */
import { createSignal, For, Show, type JSX } from 'solid-js';
import { LIMITS, rulesFor } from '@merix/analysis';
import type { InputDeclaration } from '@merix/formula';
import type { Locale } from '@core/i18n';
import type { TestRules } from '../../../tools/types';
import type { TerminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import type { TesterT } from '../../i18n/tester';
import { InputControl } from '../indicators/InputControl';

const STORAGE_KEY = 'merix.testRules';
const DEFAULTS: TestRules = {
    capital: 100_000_000,
    size: 1,
    fee: 0.0015,
    tax: 0.001,
    slippage: 0.001,
};

/** Bản đã lưu; hỏng, ngoài giới hạn hay trình duyệt chặn lưu trữ thì là mặc định. */
export function loadRules(): TestRules {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
        if (saved.version !== 1) return DEFAULTS;
        const { capital, size, fee, tax, slippage } = saved.rules;
        const rules = { capital, size, fee, tax, slippage };
        rulesFor('1D', rules);
        return rules;
    } catch {
        return DEFAULTS;
    }
}

export function saveRules(rules: TestRules): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, rules }));
    } catch {
        // Không lưu được thì lần sau dùng lại mặc định.
    }
}

/** `unit`: một đơn vị của ô nhập là bao nhiêu trong `TestRules`. */
const COST = { unit: 0.01, min: 0, max: LIMITS.cost * 100 };
const FIELDS = {
    capital: { unit: 1_000_000, min: 1, max: 1_000_000 },
    size: { unit: 0.01, min: 1, max: 100 },
    fee: COST,
    tax: COST,
    slippage: COST,
} as const;
type Field = keyof typeof FIELDS;

const declared = (name: Field): InputDeclaration => ({
    name,
    type: { kind: 'number' } as InputDeclaration['type'],
    defaultValue: null,
    min: FIELDS[name].min,
    max: FIELDS[name].max,
    span: { start: 0, end: 0 } as unknown as InputDeclaration['span'],
});
/** Bỏ sai số nhị phân: `0.07 * 100` ra `7.000000000000001`. */
const clean = (value: number) => Number(value.toPrecision(12));

const shown = (rules: TestRules, name: Field) => clean(rules[name] / FIELDS[name].unit);

/** Dòng chi phí, và cả vốn khi `capital`: cùng một câu ở ô sửa và ở kết quả cũ. */
export function rulesText(rules: TestRules, t: TesterT, locale: Locale, capital = false): string {
    const text = (name: Field) => formatNumber(shown(rules, name), locale);
    const costs = t('tester.rules', {
        fee: text('fee'),
        tax: text('tax'),
        slippage: text('slippage'),
    });
    return capital
        ? `${t('tester.capitalUsed', { capital: text('capital'), size: text('size') })}. ${costs}`
        : costs;
}

export function RulesForm(props: {
    locale: Locale;
    t: TesterT;
    tt: TerminalT;
    rules: TestRules;
    onRules(rules: TestRules): void;
}): JSX.Element {
    const [open, setOpen] = createSignal(false);
    return (
        <div class="tester-rules">
            <button
                type="button"
                class="tester-rules-line"
                aria-expanded={open()}
                title={props.t('tester.rulesEdit')}
                onClick={() => setOpen(!open())}
            >
                {rulesText(props.rules, props.t, props.locale)}
            </button>
            <Show when={open()}>
                <div class="tester-fields">
                    <For each={Object.keys(FIELDS) as Field[]}>
                        {(name) => (
                            <InputControl
                                input={declared(name)}
                                value={shown(props.rules, name)}
                                label={props.t(`tester.${name}`)}
                                locale={props.locale}
                                t={props.tt}
                                onValue={(value) =>
                                    props.onRules({
                                        ...props.rules,
                                        [name]: clean(Number(value) * FIELDS[name].unit),
                                    })
                                }
                            />
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );
}
