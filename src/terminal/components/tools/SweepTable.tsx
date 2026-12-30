/** Dò tham số: các dòng chọn khoảng dò, rồi bảng kết quả và bản đồ của hai tham số. */
import { createSignal, createUniqueId, For, Index, Show, type JSX } from 'solid-js';
import { LIMITS, type Axis, type Cell, type Report } from '@merix/analysis';
import { controlBounds, type InputDeclaration, type ParameterValue } from '@merix/formula';
import type { Locale } from '@core/i18n';
import type { SweepResult } from '../../formula/tester';
import { failureKey, type TesterKey, type TesterT } from '../../i18n/tester';
import { percent, tone } from './TestReport';

/** Chữ đang gõ: ô trống phải khác số 0. */
export type AxisDraft = Readonly<Record<'name' | 'from' | 'to' | 'step', string>>;

/** Tên hiện ra của từng tham số. */
export type Labels = Readonly<Record<string, string>>;

const read = (text: string) => (text.trim() === '' ? NaN : Number(text));
export const axisOf = ({ name, from, to, step }: AxisDraft): Axis => ({
    name,
    from: read(from),
    to: read(to),
    step: read(step),
});

const clean = (value: number) => Number(value.toPrecision(10));

/** Khoảng gợi ý: sáu giá trị quanh giá trị đang dùng, trong giới hạn đã khai. */
export function suggest(input: InputDeclaration, value: ParameterValue | undefined): AxisDraft {
    const { min, max = Infinity, step: unit } = controlBounds(input);
    const now = typeof value === 'number' ? value : (min ?? 1);
    const smallest = unit ?? (input.type.kind === 'int' ? 1 : 0);
    const wanted = Math.abs(now) / 5 || 1;
    const step = smallest
        ? Math.max(1, Math.round(wanted / smallest)) * smallest
        : Number(wanted.toPrecision(1));
    // Không khai giới hạn mà đang dương (độ dài, hệ số) thì đừng gợi ý số không hay số âm.
    const low = min ?? (now > 0 ? step : -Infinity);
    return {
        name: input.name,
        from: String(clean(Math.max(low, now - 2 * step))),
        to: String(clean(Math.min(max, now + 3 * step))),
        step: String(clean(step)),
    };
}

const PARTS = ['from', 'to', 'step'] as const;

export function SweepAxes(props: {
    t: TesterT;
    inputs: readonly InputDeclaration[];
    labels: Labels;
    params: Readonly<Record<string, ParameterValue>>;
    axes: readonly AxisDraft[];
    onAxes(axes: readonly AxisDraft[]): void;
}): JSX.Element {
    const remove = (name: string) => props.t('sweep.remove', { name: props.labels[name] ?? name });
    const unused = () => props.inputs.filter((i) => !props.axes.some((a) => a.name === i.name));
    const put = (index: number, axis: AxisDraft) => props.onAxes(props.axes.with(index, axis));
    const byName = (name: string) => props.inputs.find((input) => input.name === name)!;
    return (
        <Show
            when={props.inputs.length > 0}
            fallback={<p class="tester-note">{props.t('sweep.noInputs')}</p>}
        >
            <Index each={props.axes}>
                {(axis, index) => (
                    <div
                        class="tester-axis"
                        role="group"
                        aria-label={props.t('sweep.axis', { index: index + 1 })}
                    >
                        <label class="props-field tester-axis-name">
                            <span class="props-label">
                                {props.t('sweep.axis', { index: index + 1 })}
                            </span>
                            <select
                                value={axis().name}
                                onChange={(e) => {
                                    const { value } = e.currentTarget;
                                    put(index, suggest(byName(value), props.params[value]));
                                }}
                            >
                                <For each={props.inputs}>
                                    {(input) => (
                                        <option
                                            value={input.name}
                                            selected={input.name === axis().name}
                                            disabled={
                                                input.name !== axis().name &&
                                                !unused().includes(input)
                                            }
                                        >
                                            {props.labels[input.name]}
                                        </option>
                                    )}
                                </For>
                            </select>
                        </label>
                        <For each={PARTS}>
                            {(part) => (
                                <label class="props-field">
                                    <span class="props-label">{props.t(`sweep.${part}`)}</span>
                                    <input
                                        type="number"
                                        step="any"
                                        inputMode="decimal"
                                        value={axis()[part]}
                                        onInput={(e) =>
                                            put(index, {
                                                ...axis(),
                                                [part]: e.currentTarget.value,
                                            })
                                        }
                                    />
                                </label>
                            )}
                        </For>
                        <Show when={props.axes.length > 1}>
                            <button
                                type="button"
                                class="props-icon"
                                aria-label={remove(axis().name)}
                                title={remove(axis().name)}
                                onClick={() => props.onAxes(props.axes.toSpliced(index, 1))}
                            >
                                ×
                            </button>
                        </Show>
                    </div>
                )}
            </Index>
            <Show when={props.axes.length < LIMITS.axes && unused()[0]}>
                {(input) => (
                    <button
                        type="button"
                        class="props-text-button"
                        onClick={() =>
                            props.onAxes([
                                ...props.axes,
                                suggest(input(), props.params[input().name]),
                            ])
                        }
                    >
                        {props.t('sweep.add')}
                    </button>
                )}
            </Show>
        </Show>
    );
}

const few = (report: Report | null) => report !== null && report.trades < LIMITS.fewTrades;
/** Đủ mọi chữ số: hai bộ khác nhau không được trông giống nhau. */
const exact = (value: number, locale: Locale) =>
    value.toLocaleString(locale, { maximumFractionDigits: 12 });
export const paramsText = (params: Cell['params'], labels: Labels, locale: Locale) =>
    Object.entries(params)
        .map(([name, value]) => `${labels[name] ?? name} ${exact(value, locale)}`)
        .join(', ');

const HEADS = [
    'tester.profit',
    'tester.drawdown',
    'tester.trades',
] as const satisfies readonly TesterKey[];

export function SweepTable(props: {
    locale: Locale;
    t: TesterT;
    result: SweepResult;
    labels: Labels;
    onPick(params: Cell['params']): void;
}): JSX.Element {
    const [map, setMap] = createSignal(false);
    const id = createUniqueId();
    const text = (cell: Cell) => paramsText(cell.params, props.labels, props.locale);
    const names = () => Object.keys(props.result.cells[0]?.params ?? {});
    const hold = () => props.result.cells.find((cell) => cell.failure === null);
    const Numbers = (own: { report: Report | null }) => (
        <Show when={own.report} fallback={<td colSpan={HEADS.length}>—</td>}>
            {(report) => (
                <>
                    <td class="part" classList={tone(report().totalReturn)}>
                        {percent(report().totalReturn, props.locale)}
                    </td>
                    <td>{percent(-report().maxDrawdown, props.locale)}</td>
                    <td>
                        {exact(report().trades, props.locale)}
                        <Show when={few(report())}>
                            {' '}
                            <span class="tester-few">{props.t('tester.fewTrades')}</span>
                        </Show>
                    </td>
                </>
            )}
        </Show>
    );
    return (
        <>
            <div class="tester-line">
                <p class="tester-note" classList={{ warn: props.result.ended !== null }}>
                    {props.t(`sweep.${props.result.ended ?? 'done'}`, {
                        done: props.result.cells.length,
                        total: props.result.total,
                    })}
                </p>
                <Show when={hold()}>
                    {(cell) => (
                        <p class="tester-note">
                            {props.t('sweep.hold', {
                                train: percent(cell().train?.holdReturn ?? null, props.locale),
                                check: percent(cell().check?.holdReturn ?? null, props.locale),
                            })}
                        </p>
                    )}
                </Show>
                <Show when={names().length === 2}>
                    <div class="tester-choice" role="group" aria-label={props.t('sweep.view')}>
                        <For each={[false, true]}>
                            {(on) => (
                                <button
                                    type="button"
                                    class="props-text-button"
                                    aria-pressed={map() === on}
                                    onClick={() => setMap(on)}
                                >
                                    {props.t(on ? 'sweep.viewMap' : 'sweep.viewTable')}
                                </button>
                            )}
                        </For>
                    </div>
                </Show>
            </div>
            <Show
                when={map() && names().length === 2}
                fallback={
                    <>
                        <p class="tester-note" id={id}>
                            {props.t('sweep.table')}
                        </p>
                        <div class="tester-frame">
                            <table class="tester-table tester-sweep" aria-labelledby={id}>
                                <thead>
                                    <tr>
                                        <th scope="col" rowSpan={2}>
                                            {props.t('sweep.set')}
                                        </th>
                                        <th scope="colgroup" class="part" colSpan={HEADS.length}>
                                            {props.t('sweep.train')}
                                        </th>
                                        <th scope="colgroup" class="part" colSpan={HEADS.length}>
                                            {props.t('sweep.check')}
                                        </th>
                                    </tr>
                                    <tr>
                                        <For each={HEADS}>
                                            {(key, i) => (
                                                <th
                                                    scope="col"
                                                    classList={{ part: i() === 0 }}
                                                    aria-sort={i() === 0 ? 'descending' : undefined}
                                                >
                                                    {props.t(key)}
                                                </th>
                                            )}
                                        </For>
                                        <For each={HEADS}>
                                            {(key, i) => (
                                                <th scope="col" classList={{ part: i() === 0 }}>
                                                    {props.t(key)}
                                                </th>
                                            )}
                                        </For>
                                    </tr>
                                </thead>
                                <tbody>
                                    <For each={props.result.cells}>
                                        {(cell) => (
                                            <Show
                                                when={cell.failure}
                                                fallback={
                                                    // Bấm chỗ nào của dòng cũng được; nút cho bàn phím.
                                                    <tr
                                                        class="pickable"
                                                        onClick={() => props.onPick(cell.params)}
                                                    >
                                                        <th scope="row">
                                                            <button
                                                                type="button"
                                                                title={props.t('sweep.use')}
                                                            >
                                                                {text(cell)}
                                                            </button>
                                                        </th>
                                                        <Numbers report={cell.train} />
                                                        <Numbers report={cell.check} />
                                                    </tr>
                                                }
                                            >
                                                {(reason) => (
                                                    <tr>
                                                        <th scope="row">{text(cell)}</th>
                                                        <td class="left" colSpan={2 * HEADS.length}>
                                                            {props.t(failureKey(reason()))}
                                                        </td>
                                                    </tr>
                                                )}
                                            </Show>
                                        )}
                                    </For>
                                </tbody>
                            </table>
                        </div>
                    </>
                }
            >
                <HeatMap
                    locale={props.locale}
                    t={props.t}
                    cells={props.result.cells}
                    labels={props.labels}
                    names={names() as [string, string]}
                />
            </Show>
        </>
    );
}

/** Lãi của phần dò theo hai tham số. Màu chỉ phụ: ô nào cũng có số và dấu. */
function HeatMap(props: {
    locale: Locale;
    t: TesterT;
    cells: readonly Cell[];
    labels: Labels;
    names: readonly [string, string];
}): JSX.Element {
    const id = createUniqueId();
    const label = (axis: 0 | 1) => props.labels[props.names[axis]] ?? props.names[axis];
    const values = (name: string) =>
        [...new Set(props.cells.map((cell) => cell.params[name]!))].sort((a, b) => a - b);
    const at = (row: number, column: number) =>
        props.cells.find(
            ({ params }) => params[props.names[0]] === row && params[props.names[1]] === column,
        );
    const largest = () =>
        Math.max(0, ...props.cells.map((cell) => Math.abs(cell.train?.totalReturn ?? 0))) || 1;
    return (
        <>
            <p class="tester-note" id={id}>
                {props.t('sweep.map', { row: label(0), column: label(1) })}
            </p>
            <div class="tester-frame">
                <table class="tester-table tester-map" aria-labelledby={id}>
                    <thead>
                        <tr>
                            <th>{`${label(0)} \\ ${label(1)}`}</th>
                            <For each={values(props.names[1])}>
                                {(value) => <th scope="col">{exact(value, props.locale)}</th>}
                            </For>
                        </tr>
                    </thead>
                    <tbody>
                        <For each={values(props.names[0])}>
                            {(row) => (
                                <tr>
                                    <th scope="row">{exact(row, props.locale)}</th>
                                    <For each={values(props.names[1])}>
                                        {(column) => {
                                            const cell = at(row, column);
                                            const value = cell?.train?.totalReturn ?? null;
                                            return (
                                                <td
                                                    classList={tone(value)}
                                                    style={{
                                                        '--heat': `${Math.round((Math.abs(value ?? 0) / largest()) * 50)}%`,
                                                    }}
                                                >
                                                    {cell?.failure
                                                        ? '×'
                                                        : percent(value, props.locale, 1)}
                                                    {few(cell?.train ?? null) ? '*' : ''}
                                                </td>
                                            );
                                        }}
                                    </For>
                                </tr>
                            )}
                        </For>
                    </tbody>
                </table>
            </div>
            <p class="tester-note">{props.t('sweep.mapNote', { count: LIMITS.fewTrades })}</p>
        </>
    );
}
