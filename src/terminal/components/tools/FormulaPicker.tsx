/**
 * Chọn công thức để lọc mã: mẫu sẵn, bản nháp, chỉ báo ở ô biểu đồ đang chọn, chỉ báo trong thư viện,
 * hay thứ vừa đưa vào bảng (`target`). Chỉ giữ lựa chọn; `source()` cho biết lấy công thức ra sao.
 */
import {
    batch,
    createEffect,
    createMemo,
    createSignal,
    createUniqueId,
    For,
    Match,
    on,
    onCleanup,
    Show,
    Switch,
    type JSX,
} from 'solid-js';
import { numberFormat } from '@merix/chart';
import { presetMax, PRESETS, presetSource, type PresetFrame, type PresetId } from '@merix/analysis';
import type { Locale } from '@core/i18n';
import { LOCAL_WRITE_EVENT } from '../../../account/announce';
import { searchLibrary } from '../../../library/client';
import type { IndicatorCard } from '../../../library/types';
import type { FormulaTarget } from '../../../tools/types';
import { handedProblem } from '../../editor/handover';
import {
    PREVIEW_ID,
    type FailureReason,
    type Params,
    type UserDefId,
    type Workbench,
} from '../../formula/protocol';
import { terminalT } from '../../i18n';
import { editorT } from '../../i18n/editor';
import { formatNumber, parseNumber } from '../../i18n/numbers';
import { echoNumber } from '../numberText';
import { scanT, type ScanKey } from '../../i18n/scan';
import { loadDrafts, onDraftsChange } from '../../indicators/drafts';
import type { IndicatorInstance, WantedIndicator } from '../../indicators/instance';
import { failureText } from '../../indicators/lines';
import { effectiveParams } from '../../indicators/resolve';
import { isUserDefId, userInfo, type DefId } from '../../indicators/user';
import { readWorkspace, WORKSPACE_KEY } from '../../workspace/storage';
import { browserStorage } from '../../workspace/watchlists';
import { checkNumber } from '../checkNumber';
import { SearchPicker } from '../SearchPicker';
import { createKept, createLasting } from './kept';
import { toolTarget } from './target';
import type { ToolTarget } from './types';

type Kind = 'given' | 'preset' | 'mine' | 'chart' | 'library';
const KINDS = ['preset', 'mine', 'chart', 'library'] as const satisfies readonly Kind[];

const VALUE_LABEL: Record<PresetId, ScanKey> = {
    rsiBelow: 'scan.value.rsi',
    rsiAbove: 'scan.value.rsi',
    aboveSma: 'scan.value.sma',
    belowSma: 'scan.value.sma',
    volumeSpike: 'scan.value.volume',
};

/** Chỉ báo cho thấy mẫu sẵn trên biểu đồ; `value` là số người dùng gõ. */
const presetIndicators = (preset: PresetId, value: number): readonly WantedIndicator[] => {
    if (preset === 'volumeSpike') return [{ defId: 'volume' }, { defId: 'volumeMa' }];
    if (preset === 'aboveSma' || preset === 'belowSma')
        return [{ defId: 'sma', params: { length: value } }];
    return [{ defId: 'rsi' }];
};

export type Formula =
    | {
          readonly ok: true;
          readonly target: FormulaTarget;
          readonly params: Params;
          readonly hidden: boolean;
      }
    | { readonly ok: false; readonly text: string };

export interface ScanSource {
    name(): string;
    readonly preset: boolean;
    /**
     * Chỉ báo cho thấy điều kiện này trên biểu đồ, với tham số sẽ gửi đi: đọc sau `formula()`. Công thức
     * chưa lưu ở đâu thì không có.
     */
    readonly indicators: readonly WantedIndicator[];
    /** Phần sau `#scan=` dẫn lại đúng nó: bản trong thư viện, hay `formula` là chữ trong trình soạn. */
    readonly link?: string | undefined;
    /** Đã biết là có phần ẩn; `false` thì có thể chưa biết. */
    hidden(): boolean;
    /** Đã biết là không mở được, và vì sao. */
    problem?(): string | null;
    formula(): Promise<Formula>;
}

/** "Breakout (50; 0.5)": dấu chấm phẩy vì dấu phẩy là của hàng nghìn. */
export function withInputs(name: string, params: Params, locale: Locale): string {
    const values = Object.values(params).map((value) =>
        typeof value === 'number'
            ? numberFormat(locale, { maximumFractionDigits: 12 }).format(value)
            : value,
    );
    return values.length > 0 ? `${name} (${values.join('; ')})` : name;
}

const WAIT = 300;
/** Trần của `q` ở máy chủ, tính theo điểm mã. */
const MAX_QUERY = 80;
const SIGNALS = ['FILTER', 'COLUMN'] as const;
type Cursors = Partial<Record<(typeof SIGNALS)[number], string>>;

/** Chỉ báo của thư viện lọc được. Máy chủ lọc một tín hiệu mỗi lượt, nên mỗi trang là hai lượt. */
function createLibrary(active: () => boolean) {
    const [query, setQuery] = createSignal('');
    const wanted = createMemo(() =>
        Array.from(query().normalize('NFC').trim()).slice(0, MAX_QUERY).join(''),
    );
    const tooShort = () => Array.from(wanted()).length === 1;
    const [cards, setCards] = createSignal<readonly IndicatorCard[]>([]);
    /** `null`: chưa tải trang nào. Tín hiệu không còn trang sau thì không có mặt. */
    const [cursors, setCursors] = createSignal<Cursors | null>(null);
    const [state, setState] = createSignal<'idle' | 'loading' | 'failed'>('idle');
    // Câu trả lời của chữ cũ, hay tới sau khi bảng đã đóng, thì bỏ.
    let turn = 0;
    const load = async () => {
        const mine = ++turn;
        setState('loading');
        const from = cursors();
        const asked = SIGNALS.filter((signal) => from === null || signal in from);
        const pages = await Promise.all(
            asked.map((signal) =>
                searchLibrary({ q: wanted(), signal, after: from?.[signal] ?? '' }),
            ),
        );
        if (mine !== turn) return;
        const next: Cursors = {};
        const found: IndicatorCard[] = [];
        for (const [i, page] of pages.entries()) {
            if (!page.ok) return void setState('failed');
            found.push(...page.data.items);
            if (page.data.nextCursor !== null) next[asked[i]!] = page.data.nextCursor;
        }
        const have = new Set(cards().map((card) => card.indicatorId));
        const fresh = found
            .filter(({ indicatorId: id }) => !have.has(id) && have.add(id))
            .sort((a, b) => b.useCount - a.useCount);
        batch(() => {
            setCards([...cards(), ...fresh]);
            setCursors(next);
            setState('idle');
        });
    };
    createEffect(
        on([active, wanted], ([open, q]) => {
            turn += 1;
            setCards([]);
            setCursors(null);
            setState('idle');
            if (!open || tooShort()) return;
            if (q === '') return void load();
            setState('loading');
            const timer = setTimeout(() => void load(), WAIT);
            onCleanup(() => clearTimeout(timer));
        }),
    );
    onCleanup(() => (turn += 1));
    const more = () => Object.keys(cursors() ?? {}).length > 0;
    return { cards, more, state, tooShort, setQuery, load };
}

export function createFormulaPicker(props: {
    readonly locale: Locale;
    readonly target: ToolTarget | null;
    loadHost(): Promise<Workbench>;
    /** Chỉ báo của ô đang chọn ở biểu đồ bên cạnh; không có biểu đồ thì đọc bố cục đã lưu. */
    chartIndicators?: (() => readonly IndicatorInstance[]) | undefined;
    /** Các nến sẽ xét. */
    frame(): PresetFrame;
    /** Nhấn Enter ở ô số. */
    onEnter(): void;
}): {
    /** `null`: chưa chọn, hay ô số đang sai. */
    source(): ScanSource | null;
    view(): JSX.Element;
} {
    const { locale } = props;
    const [t, et, tt] = [scanT(locale), editorT(locale), terminalT(locale)];
    const id = createUniqueId();
    const storage = browserStorage();

    const [kind, setKind] = createLasting<Kind>('kind', 'preset');
    // Terminal bỏ `target` khi bảng gỡ, nên bảng tự nhớ nó cho lần mở sau. Rời trang thì không: tên và
    // tham số của nó đọc sống từ host.
    const [given, setGiven] = createKept<ToolTarget | null>('given', null);
    // Phần để dựng lại nó sau khi rời trang. Công thức đang soạn thì địa chỉ của trang mang.
    const [givenId, setGivenId] = createLasting<Pick<ToolTarget, 'defId' | 'params'> | null>(
        'givenId',
        null,
    );
    createEffect(() => {
        const now = given();
        const lasts = now && now.defId !== PREVIEW_ID;
        setGivenId(lasts ? { defId: now.defId, params: { ...now.params } } : null);
    });
    const take = (target: ToolTarget | null) =>
        batch(() => {
            setGiven(target);
            setKind((now) => (target ? 'given' : now === 'given' ? 'preset' : now));
        });
    if (props.target) take(props.target);
    else if (kind() === 'given' && !given()) {
        const last = givenId();
        if (last) setGiven(toolTarget(last, locale));
        else setKind('preset');
    }
    // Vừa đưa vào thứ khác thì chọn nó; thứ đó bị rút lại thì về mẫu sẵn.
    createEffect(on(() => props.target, take, { defer: true }));
    // Tên, tham số và việc lọc được hay không chỉ có sau khi host nạp công thức.
    createEffect(() => {
        if (kind() === 'given' || kind() === 'chart') void props.loadHost().catch(() => {});
    });

    /** Qua host: tham số cũ không còn hợp bị bỏ, và biết có phần ẩn hay không. */
    const fromHost = (target: ToolTarget): ScanSource => {
        const name = () => target.name || tt('indicator.user.unnamed');
        const failed = (reason: FailureReason) =>
            `${name()}: ${failureText(reason, tt, target.defId)}.`;
        const info = () => (isUserDefId(target.defId) ? userInfo(target.defId) : null);
        return {
            name,
            preset: false,
            get indicators() {
                const { defId, params } = target;
                return defId === PREVIEW_ID ? [] : [{ defId, params: { ...params } }];
            },
            link:
                target.defId === PREVIEW_ID
                    ? 'formula'
                    : target.defId.startsWith('lib:')
                      ? target.defId.slice(4)
                      : undefined,
            hidden: () => {
                const now = info();
                return now?.state === 'ready' && now.server;
            },
            problem: () => {
                const now = info();
                if (now?.state === 'failed') return failed(now.reason);
                const why = handedProblem(target.source);
                return why && t(`fail.${why}`);
            },
            async formula() {
                const host = await props.loadHost().catch(() => null);
                // Lần nạp hỏng (mất mạng) không tự lặp lại: bấm chạy là thử lại.
                if (info()?.state === 'failed') host?.retry(target.defId as UserDefId);
                const got = await host?.serverTarget(target.defId).catch(() => null);
                // Tới đây công thức mới chắc chắn đã nạp: trước đó `target.params` có thể còn rỗng.
                if (!got) return { ok: false, text: t('fail.host') };
                if ('reason' in got) return { ok: false, text: failed(got.reason) };
                const why = handedProblem(target.source, got);
                if (why) return { ok: false, text: t(`fail.${why}`) };
                return { ok: true, ...got, params: { ...target.params } };
            },
        };
    };
    const targetOf = (
        { defId, params = {} }: Pick<IndicatorInstance, 'defId' | 'params'>,
        name = '',
    ): ToolTarget => ({
        defId,
        get params() {
            return effectiveParams({ id: '', defId, params });
        },
        get name() {
            return name || (isUserDefId(defId) ? (userInfo(defId).name ?? '') : '');
        },
    });

    /* ------------------------------------------------------------- mẫu sẵn */

    const [presetId, setPresetId] = createLasting<PresetId>('preset', PRESETS[0]!.id);
    const preset = () => PRESETS.find((each) => each.id === presetId())!;
    const [text, setText] = createLasting('value', formatNumber(PRESETS[0]!.defaultValue, locale));
    const value = createMemo(() => {
        const { min, max } = preset();
        const whole = presetId() === 'aboveSma' || presetId() === 'belowSma';
        const typed = parseNumber(text());
        const checked = checkNumber(String(typed ?? ''), { min, max, whole }, tt, locale);
        const frame = props.frame();
        const longest = presetMax(presetId(), frame);
        return typeof checked === 'number' && checked > longest
            ? t('scan.tooLong', { within: frame.within, max: longest })
            : checked;
    });
    const wrong = () => {
        const now = value();
        return typeof now === 'string' ? now : null;
    };
    const presetFields = () => (
        <>
            <div class="props-field">
                <label class="props-label" for={`${id}-preset`}>
                    {t('scan.preset')}
                </label>
                <select
                    id={`${id}-preset`}
                    aria-describedby={`${id}-help`}
                    onChange={(event) => {
                        setPresetId(event.currentTarget.value as PresetId);
                        setText(formatNumber(preset().defaultValue, locale));
                    }}
                >
                    <For each={PRESETS}>
                        {(each) => (
                            <option value={each.id} selected={each.id === presetId()}>
                                {t(`scan.preset.${each.id}`)}
                            </option>
                        )}
                    </For>
                </select>
                <p class="scan-note" id={`${id}-help`}>
                    {t(`scan.help.${presetId()}`)}
                </p>
            </div>
            <div class="props-field">
                <label class="props-label" for={`${id}-value`}>
                    {t(VALUE_LABEL[presetId()])}
                </label>
                <input
                    id={`${id}-value`}
                    // Không phải `type="number"`: ô đó bỏ mất dấu phẩy ở trình duyệt tiếng Anh, "0,3" thành 3.
                    type="text"
                    inputMode="decimal"
                    autocomplete="off"
                    value={text()}
                    aria-invalid={wrong() !== null}
                    aria-describedby={`${id}-wrong`}
                    onInput={(event) => setText(event.currentTarget.value)}
                    onChange={(event) => setText(echoNumber(event.currentTarget.value))}
                    onKeyDown={(event) => event.key === 'Enter' && props.onEnter()}
                />
                <span class="field-error" id={`${id}-wrong`} role="status">
                    {wrong()}
                </span>
            </div>
        </>
    );

    /* ------------------------------------------------------- nháp, biểu đồ */

    /** Danh sách tính lại khi `stale` đổi, chỉ lúc nguồn đó đang được chọn. */
    const listOf = (own: Kind, read: () => readonly ToolTarget[]) => {
        const [stale, setStale] = createSignal(0);
        const list = createMemo(() => (stale(), kind() === own ? read() : []));
        const [chosen, setChosen] = createLasting<{ at: number; defId: DefId } | null>(own, null);
        /** Danh sách đổi chỗ thì theo chỉ báo; một chỉ báo nằm hai lần thì theo vị trí. */
        const at = createMemo(() => {
            const want = chosen();
            if (want === null || list()[want.at]?.defId === want.defId) return want?.at ?? 0;
            return Math.max(
                0,
                list().findIndex(({ defId }) => defId === want.defId),
            );
        });
        const optionName = ({ name, params }: ToolTarget) => {
            const shown = name || tt('indicator.user.unnamed');
            return list().filter((other) => other.name === name).length > 1
                ? withInputs(shown, params, locale)
                : shown;
        };
        return {
            list,
            reread: () => setStale((n) => n + 1),
            picked: () => list()[at()],
            select: (label: ScanKey) => (
                <div class="props-field">
                    <label class="props-label" for={`${id}-${own}`}>
                        {t(label)}
                    </label>
                    <select
                        id={`${id}-${own}`}
                        onChange={(event) => {
                            const next = Number(event.currentTarget.value);
                            setChosen({ at: next, defId: list()[next]!.defId });
                        }}
                    >
                        <For each={list()}>
                            {(each, i) => (
                                <option value={i()} selected={i() === at()}>
                                    {optionName(each)}
                                </option>
                            )}
                        </For>
                    </select>
                </div>
            ),
        };
    };

    const mine = listOf('mine', () =>
        loadDrafts(storage).map(({ id: draft, name, params }) =>
            targetOf({ defId: `custom:${draft}`, params }, name),
        ),
    );
    onCleanup(onDraftsChange(mine.reread));

    const inWorkspace = () => {
        let raw: string | null = null;
        try {
            raw = storage?.getItem(WORKSPACE_KEY) ?? null;
        } catch {
            // Kho bị chặn: như không có chỉ báo nào.
        }
        const { slots, activeSlot } = readWorkspace(raw);
        return slots[activeSlot]!.indicators;
    };
    const chart = listOf('chart', () =>
        (props.chartIndicators?.() ?? inWorkspace())
            .filter(({ defId }) => {
                const info = isUserDefId(defId) ? userInfo(defId) : null;
                return (
                    info?.state === 'ready' &&
                    SIGNALS.some((signal) => info.signals.includes(signal))
                );
            })
            .map((inst) => targetOf(inst)),
    );
    const onWrite = (event: Event) =>
        (event as CustomEvent<string>).detail === WORKSPACE_KEY && chart.reread();
    globalThis.addEventListener(LOCAL_WRITE_EVENT, onWrite);
    onCleanup(() => globalThis.removeEventListener(LOCAL_WRITE_EVENT, onWrite));

    /* ------------------------------------------------------------ thư viện */

    const [card, setCard] = createLasting<IndicatorCard | null>('card', null);
    const library = createLibrary(() => kind() === 'library' && card() === null);
    const items = createMemo(() =>
        library.cards().map((each) => ({
            id: String(each.indicatorId),
            label: each.name,
            card: each,
        })),
    );
    const about = ({ author, visibility }: IndicatorCard) =>
        `${visibility === 'OPEN' ? et('library.open') : tt('indicator.user.hidden')} · ${et('library.by', { author: author.handle })}`;
    const libraryEmpty = () => {
        if (library.tooShort()) return et('library.tooShort');
        if (library.state() === 'failed') return et('library.failed');
        return library.state() === 'loading' ? et('library.loading') : t('scan.libraryEmpty');
    };
    let other: HTMLButtonElement | undefined;
    // Đổi nguồn bằng phím mũi tên đi ngang qua ô tìm: chỉ lấy tiêu điểm khi bấm "Chọn chỉ báo khác".
    let returning = false;
    const libraryFields = () => (
        <Show
            when={card()}
            fallback={
                <div class="scan-library">
                    <SearchPicker
                        items={items()}
                        label={t('scan.source.library')}
                        autoFocus={returning}
                        placeholder={et('library.search')}
                        emptyText={libraryEmpty()}
                        onQuery={library.setQuery}
                        onClose={() => false}
                        onChoose={(item) => {
                            setCard(item.card);
                            other?.focus();
                        }}
                        renderItem={(item) => (
                            <span class="user-row">
                                <bdi class="search-label">{item.label}</bdi>
                                <span class="user-row-note">{about(item.card)}</span>
                            </span>
                        )}
                    />
                    <Show when={library.state() === 'failed' || library.more()}>
                        <button
                            type="button"
                            class="btn btn-secondary"
                            aria-disabled={library.state() === 'loading'}
                            onClick={() => library.state() !== 'loading' && void library.load()}
                        >
                            {library.state() === 'failed' ? tt('legend.retry') : et('library.more')}
                        </button>
                    </Show>
                </div>
            }
        >
            {(now) => (
                <div class="scan-card">
                    <p>
                        <bdi class="search-label">{now().name}</bdi>
                        <span class="scan-note">{about(now())}</span>
                    </p>
                    <button
                        ref={(el) => (other = el)}
                        type="button"
                        class="btn btn-secondary"
                        onClick={() => {
                            returning = true;
                            setCard(null);
                            returning = false;
                        }}
                    >
                        {t('scan.other')}
                    </button>
                </div>
            )}
        </Show>
    );

    const source = createMemo((): ScanSource | null => {
        switch (kind()) {
            case 'given':
                return given() && fromHost(given()!);
            case 'mine': {
                const now = mine.picked();
                return now ? fromHost(now) : null;
            }
            case 'chart': {
                const now = chart.picked();
                return now ? fromHost(now) : null;
            }
            case 'library': {
                const now = card();
                return (
                    now && {
                        name: () => now.name,
                        preset: false,
                        indicators: [{ defId: `lib:${now.latestVersionId}` }],
                        link: String(now.latestVersionId),
                        hidden: () => now.visibility === 'PROTECTED',
                        formula: async () => ({
                            ok: true,
                            target: { versionId: now.latestVersionId },
                            params: {},
                            hidden: now.visibility === 'PROTECTED',
                        }),
                    }
                );
            }
            case 'preset': {
                const [which, now] = [presetId(), value()];
                if (typeof now === 'string') return null;
                const frame = props.frame();
                return {
                    name: () => t(`scan.name.${which}`, { value: formatNumber(now, locale) }),
                    preset: true,
                    indicators: presetIndicators(which, now),
                    hidden: () => false,
                    formula: async () => ({
                        ok: true,
                        target: { source: presetSource(which, now, frame) },
                        params: {},
                        hidden: false,
                    }),
                };
            }
        }
    });

    return {
        source,
        view: () => (
            <>
                <div class="props-field">
                    <label class="props-label" for={`${id}-source`}>
                        {t('scan.source')}
                    </label>
                    <select
                        id={`${id}-source`}
                        onChange={(event) => setKind(event.currentTarget.value as Kind)}
                    >
                        <Show when={given()}>
                            {(target) => (
                                <option value="given" selected={kind() === 'given'}>
                                    {/* Liên kết tới chỉ báo không có hay đã gỡ thì không bao giờ có tên. */}
                                    {target().name || fromHost(target()).problem?.()
                                        ? t('scan.source.given', {
                                              name: withInputs(
                                                  fromHost(target()).name(),
                                                  target().params,
                                                  locale,
                                              ),
                                          })
                                        : et('editor.loading')}
                                </option>
                            )}
                        </Show>
                        <For each={KINDS}>
                            {(each) => (
                                <option value={each} selected={kind() === each}>
                                    {t(`scan.source.${each}`)}
                                </option>
                            )}
                        </For>
                    </select>
                </div>
                <Switch>
                    <Match when={kind() === 'preset'}>{presetFields()}</Match>
                    <Match when={kind() === 'mine'}>
                        <Show
                            when={mine.list().length > 0}
                            fallback={<p class="scan-note">{et('mine.empty')}</p>}
                        >
                            {mine.select('scan.draft')}
                            <p class="scan-note">{t('scan.draftHint')}</p>
                        </Show>
                    </Match>
                    <Match when={kind() === 'chart'}>
                        <Show
                            when={chart.list().length > 0}
                            fallback={<p class="scan-note">{t('scan.chartEmpty')}</p>}
                        >
                            {chart.select('scan.indicator')}
                        </Show>
                    </Match>
                    <Match when={kind() === 'library'}>{libraryFields()}</Match>
                </Switch>
            </>
        ),
    };
}
