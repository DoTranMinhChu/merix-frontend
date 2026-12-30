/**
 * Phần không có giao diện của trang cảnh báo: câu mô tả, biểu mẫu thành thứ gửi đi, mức của một đường ở
 * phiên tới, và bản đang điền được giữ qua lần tải lại. Không Solid.
 */
import { lineLevels, type AlertCondition, type LineGeometry } from '@merix/analysis';
import type { Bar } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { ALERT_FORM_KEY } from '../../account/editorBuffer';
import { hasHidden } from '../../library/text';
import type {
    AlertFire,
    AlertInput,
    AlertPatch,
    AlertView,
    FormulaTarget,
} from '../../tools/types';
import type { AlertDraft } from '../components/tools/types';
import { alertsT, alertsVi, type AlertsKey } from '../i18n/alerts';
import { writeDate } from '../i18n/dates';
import { formatNumber, parseNumber } from '../i18n/numbers';

/** Số phiên máy chủ gửi cho một lần xét; mức của đường xiên có điểm neo cũ hơn phụ thuộc vào nó. */
export const SESSIONS = 1500;
/** Giới hạn của backend, theo điểm mã. */
const MAX_LABEL = 120;
const MAX_MESSAGE = 200;

/** Đổi nến đầu thì OBV và trung bình của nó đổi như nhau, nên so hai đường ấy ở đâu cũng ra một kết quả. */
export const TOTAL_EXAMPLE = `indicator("OBV")
obv = cum(sign(change(close)) * volume)
filter(obv > sma(obv, 20))`;

export const CONDITIONS = ['CROSS', 'CROSS_UP', 'CROSS_DOWN', 'ABOVE', 'BELOW'] as const;

export interface AlertForm {
    /** `null`: chưa chọn, theo phía mức đang nằm (`conditionToward`). */
    readonly condition: AlertCondition | null;
    /** Chữ trong ô mức, theo ngôn ngữ của trang. */
    readonly level: string;
    /** Chỉ báo so với giá đóng cửa hay với một mức. */
    readonly against: 'close' | 'level';
    readonly repeat: boolean;
    /** YYYY-MM-DD, hoặc `''`. */
    readonly expiresOn: string;
    readonly message: string;
}

/** Giá mà người đặt đang nhìn. */
export interface AlertPrices {
    /** Mốc giá của các nến ấy; `null` là mã chưa từng điều chỉnh, `undefined` là chưa biết. */
    readonly basis: string | null | undefined;
    readonly last: number | null;
    /** Phiên mới nhất. */
    readonly session: string | null;
    /** Mức của đường vẽ ở phiên tới. */
    readonly line: number | null;
}

export type AlertProblems = Partial<
    Record<'daily' | 'level' | 'expiresOn' | 'message' | 'prices', AlertsKey>
>;

/** Hai chữ số lẻ như trên biểu đồ, hay tới bốn khi có: mức đã điều chỉnh, chỉ báo dao động nhỏ. */
export function levelText(value: number, locale: Locale): string {
    const decimals = String(Number(value.toFixed(4))).split('.')[1]?.length ?? 0;
    return formatNumber(value, locale, { precision: Math.max(2, decimals) });
}

/** Cảnh báo theo dõi gì, thành một câu. */
export function describeAlert(
    alert: Pick<AlertView, 'kind' | 'condition' | 'level' | 'label'>,
    locale: Locale,
): string {
    const t = alertsT(locale);
    const { kind, condition, level, label } = alert;
    if (kind === 'FORMULA' || condition === null) return t('alerts.is.FORMULA', { name: label });
    const close = t('alerts.what.close');
    const [what, against] =
        level === null
            ? [close, t('alerts.what.line', { name: label })]
            : [kind === 'PRICE' ? close : label, levelText(level, locale)];
    return t(`alerts.is.${condition}`, { what, level: against });
}

/**
 * Điều đã xảy ra ở một lần báo, theo điều kiện và mức của lúc ấy: cảnh báo có thể đã được sửa. Lần báo
 * cũ không ghi lại hai thứ đó thì không đoán.
 */
export function describePast(
    fire: Omit<AlertFire, 'alertId'>,
    { kind, label }: Pick<AlertView, 'kind' | 'label'>,
    locale: Locale,
): string {
    const { condition = null } = fire;
    // Của cảnh báo giá thì mức đã đặt cũng là mức ở phiên ấy.
    const level = fire.alertLevel ?? (kind === 'PRICE' ? fire.level : null);
    if (kind === 'FORMULA' || condition !== null)
        return describeAlert({ kind, condition, level, label }, locale);
    const t = alertsT(locale);
    const what = kind === 'PRICE' ? t('alerts.what.close') : t('alerts.what.line', { name: label });
    return t('alerts.was', { what });
}

/** Một lần báo, cạnh câu mô tả của cảnh báo. Mức của chỉ báo (RSI 70) không phải giá nên không kèm. */
export function describeFire(
    fire: Omit<AlertFire, 'alertId'>,
    kind: AlertView['kind'],
    locale: Locale,
): string {
    const t = alertsT(locale);
    const close = levelText(fire.close, locale);
    return fire.level === null || kind === 'INDICATOR'
        ? t('alerts.fireLine', { close })
        : t('alerts.fireLevel', { close, level: levelText(fire.level, locale) });
}

/**
 * Cảnh báo đang thế nào và làm gì tiếp; từ trạng thái đứng riêng ở `alerts.state.*`. `said`: phiên đã xét mà
 * đầu danh sách nói rồi, nên dòng nào cũng xét tới đó thì không nhắc lại.
 */
export function explainState(alert: AlertView, locale: Locale, said?: string | null): string {
    const t = alertsT(locale);
    const day = (iso: string) => writeDate(iso, locale);
    const { symbol, lastFire, state } = alert;
    const past = lastFire?.condition ? describePast(lastFire, alert, locale) : null;
    // Câu mô tả ngay phía trên đã nói rồi, trừ khi điều kiện hay mức đã đổi sau lần báo ấy.
    const changed = past !== null && past !== describeAlert(alert, locale);
    const last =
        lastFire &&
        t(changed ? 'alerts.lastFireWas' : 'alerts.lastFire', {
            session: day(lastFire.session),
            close: levelText(lastFire.close, locale),
            what: past ?? '',
        });
    const parts = {
        ACTIVE: () => [
            alert.waitingForPrices && t('alerts.waiting', { symbol }),
            alert.checkedSession !== said &&
                t('alerts.checked', { session: day(alert.checkedSession) }),
            last,
        ],
        PAUSED: () => [t('alerts.paused'), last],
        FIRED: () => [last, t('alerts.fired')],
        STOPPED: () => {
            const key = `alerts.stop.${alert.stopReason}`;
            const date = day(alert.expiresOn ?? alert.checkedSession);
            return [
                t(key in alertsVi ? (key as AlertsKey) : 'alerts.stop.unknown', { symbol, date }),
                alert.stopReason === 'FAILED' &&
                    alert.kind === 'INDICATOR' &&
                    alert.level !== null &&
                    t('alerts.stop.total'),
                last,
            ];
        },
    }[state]();
    return parts.filter(Boolean).join(' ');
}

/** Tên lưu cùng cảnh báo, hiện trong danh sách và thông báo. Mức sẽ đổi theo giá nên không nằm ở đây. */
function labelOf(draft: AlertDraft, locale: Locale): string {
    const t = alertsT(locale);
    if (draft.kind === 'PRICE') return t('alerts.what.close');
    const name = draft.kind === 'FORMULA' ? draft.target.name : draft.name;
    const shown = [...name].filter((char) => !hasHidden(char, false));
    return shown.slice(0, MAX_LABEL).join('').trim() || t('alerts.what.unnamed');
}

/** Mức đang ở trên giá thì chờ giá lên tới, ở dưới thì chờ giá xuống tới. */
export function conditionToward(level: number | null, last: number | null): AlertCondition {
    if (level === null || last === null || level === last) return 'CROSS';
    return level > last ? 'CROSS_UP' : 'CROSS_DOWN';
}

/**
 * Điều kiện đã chọn, hay điều kiện hợp với phía mà mức đang nằm. Chỉ báo thì không đoán: chưa biết giá
 * trị của nó ở phiên gần nhất.
 */
export function conditionOf(
    draft: AlertDraft,
    form: AlertForm,
    prices: AlertPrices,
): AlertCondition {
    if (form.condition !== null) return form.condition;
    if (draft.kind === 'INDICATOR') return 'CROSS';
    const level = draft.kind === 'PRICE' ? parseNumber(form.level) : prices.line;
    return conditionToward(level, prices.last);
}

/** Xa tới mức có thể là gõ nhầm đơn vị hay nhầm dấu. */
export const isFar = (level: number | null, last: number | null): boolean =>
    level !== null && last !== null && last > 0 && Math.abs(level / last - 1) > 0.5;

function readLevel(
    text: string,
    isPrice: boolean,
): { readonly level: number | null; readonly problem?: AlertsKey } {
    const level = parseNumber(text);
    if (level === null) return { level, problem: 'alerts.problem.level' };
    return isPrice && level <= 0 ? { level, problem: 'alerts.problem.positive' } : { level };
}

function readMessage(text: string): { readonly message: string; readonly problem?: AlertsKey } {
    const message = text.replace(/\r\n/g, '\n').trim();
    const bad = [...message].length > MAX_MESSAGE || hasHidden(message, true);
    return bad ? { message, problem: 'alerts.problem.message' } : { message };
}

const isPast = (day: string, session: string | null) =>
    day !== '' && session !== null && day <= session;

/** Chỉ giữ những vấn đề có thật; `null` khi không có cái nào. */
function found(problems: AlertProblems): AlertProblems | null {
    const real = Object.entries(problems).filter(([, key]) => key !== undefined);
    return real.length ? Object.fromEntries(real) : null;
}

/**
 * Thứ gửi đi khi đặt một cảnh báo mới, hoặc những gì phải sửa trước. `target` luôn là `null`: hỏi được
 * nó thì phải chờ host, nên người gọi điền sau khi biểu mẫu đã đúng. Tham số cũng đọc lại lúc đó.
 */
export function alertInput(
    draft: AlertDraft,
    form: AlertForm,
    prices: AlertPrices,
    locale: Locale,
): { readonly input: AlertInput } | { readonly problems: AlertProblems } {
    const levelled =
        draft.kind === 'PRICE' || (draft.kind === 'INDICATOR' && form.against === 'level');
    const isPrice = draft.kind === 'PRICE';
    const read = levelled ? readLevel(form.level, isPrice) : { level: null };
    const { message, problem: messageProblem } = readMessage(form.message);
    const needsBasis = levelled || draft.kind === 'DRAWING';
    const problems = found({
        daily: 'daily' in draft && !draft.daily ? 'alerts.problem.weekly' : undefined,
        level: read.problem,
        expiresOn: isPast(form.expiresOn, prices.session) ? 'alerts.problem.expiresOn' : undefined,
        message: messageProblem,
        prices: needsBasis && prices.basis === undefined ? 'alerts.problem.prices' : undefined,
    });
    if (problems) return { problems };
    return {
        input: {
            symbol: draft.symbol,
            kind: draft.kind,
            condition: draft.kind === 'FORMULA' ? null : conditionOf(draft, form, prices),
            level: read.level,
            priceBasis: prices.basis ?? null,
            geometry: draft.kind === 'DRAWING' ? draft.geometry : null,
            target: null,
            params: 'target' in draft ? draft.target.params : {},
            plotId: draft.kind === 'INDICATOR' ? draft.plotId : null,
            label: labelOf(draft, locale),
            repeat: form.repeat,
            expiresOn: form.expiresOn || null,
            message,
        },
    };
}

export const formOf = (alert: AlertView, locale: Locale): AlertForm => ({
    condition: alert.condition,
    level: alert.level === null ? '' : levelText(alert.level, locale),
    against: alert.level === null ? 'close' : 'level',
    repeat: alert.repeat,
    expiresOn: alert.expiresOn ?? '',
    message: alert.message,
});

/** Lưu xong thì nó được theo dõi lại: sửa một cảnh báo đã báo xong mà nó vẫn nằm im thì không ai ngờ. */
export const savesActive = ({ state }: AlertView): boolean =>
    state === 'FIRED' || state === 'STOPPED';

/** Chỉ những gì đã đổi: mức không sửa thì không gửi, vì nó đang theo mốc giá của máy chủ. */
export function alertPatch(
    alert: AlertView,
    form: AlertForm,
    prices: AlertPrices,
    locale: Locale,
): { readonly patch: AlertPatch } | { readonly problems: AlertProblems } {
    const before = formOf(alert, locale);
    const resume = savesActive(alert);
    const newLevel = alert.level !== null && form.level.trim() !== before.level;
    const read = newLevel ? readLevel(form.level, alert.kind === 'PRICE') : null;
    const { message, problem: messageProblem } = readMessage(form.message);
    const newExpiry = form.expiresOn !== before.expiresOn;
    const problems = found({
        level: read?.problem,
        expiresOn:
            (newExpiry || resume) && isPast(form.expiresOn, prices.session)
                ? 'alerts.problem.expiresOn'
                : undefined,
        message: messageProblem,
        prices: newLevel && prices.basis === undefined ? 'alerts.problem.prices' : undefined,
    });
    if (problems) return { problems };
    return {
        patch: {
            ...(resume && { state: 'ACTIVE' }),
            ...(form.condition !== alert.condition && { condition: form.condition }),
            ...(read && { level: read.level, priceBasis: prices.basis ?? null }),
            ...(form.repeat !== alert.repeat && { repeat: form.repeat }),
            ...(newExpiry && { expiresOn: form.expiresOn || null }),
            ...(message !== alert.message && { message }),
        },
    };
}

const DAY = 24 * 3_600_000;
const VIETNAM = 7 * 3_600_000;

/**
 * Mức của đường vẽ ở phiên tới, tính như máy chủ sẽ tính: theo số thứ tự của các nến gần nhất cộng một
 * nến mới. `null` khi đường chưa có mức ở đó.
 */
export function nextLevel(geometry: LineGeometry, bars: readonly Bar[]): number | null {
    const last = bars.at(-1);
    if (last === undefined) return null;
    const weekday = new Date(last.time + VIETNAM).getUTCDay();
    const gap = weekday === 5 ? 3 : weekday === 6 ? 2 : 1;
    const next = { ...last, time: last.time + gap * DAY };
    return lineLevels(geometry, [...bars.slice(1 - SESSIONS), next]).at(-1) ?? null;
}

/** Bản đang điền của một cảnh báo mới. */
export interface KeptForm {
    /** Người đang điền; `null` là khách. */
    readonly owner: number | null;
    readonly draft: AlertDraft;
    readonly form: AlertForm;
    /** Người dùng đã điền gì đó: yêu cầu mới không được tự thay bản này. */
    readonly touched?: boolean;
    /** Mốc giá của hình vẽ hay mức; vắng khi chưa biết. */
    readonly basis?: string | null;
    /** Công thức nháp của khách: bản xem trước của trình soạn không sống qua lần tải lại. */
    readonly target?: FormulaTarget;
}

/** Trả chuỗi đã ghi, để người ghi nhận ra nó; `null` khi kho bị chặn hay đầy. */
export function keepForm(kept: KeptForm): string | null {
    // Đọc cả các getter của `draft.target` trước khi đụng tới kho.
    const text = JSON.stringify(kept);
    try {
        sessionStorage.setItem(ALERT_FORM_KEY, text);
        return text;
    } catch {
        return null;
    }
}

/** `written`: chỉ bỏ đúng bản này, vì một biểu mẫu khác có thể đã ghi đè. */
export function dropForm(written?: string | null): void {
    try {
        if (written === undefined || sessionStorage.getItem(ALERT_FORM_KEY) === written)
            sessionStorage.removeItem(ALERT_FORM_KEY);
    } catch {
        // Kho bị chặn thì cũng không có gì trong đó.
    }
}

/** Bản đang điền của người này, hay của khách vừa đăng nhập. Bản của người khác thì xoá. */
export function keptForm(owner: number | null): KeptForm | null {
    try {
        const kept = JSON.parse(
            sessionStorage.getItem(ALERT_FORM_KEY) ?? 'null',
        ) as KeptForm | null;
        if (kept === null) return null;
        if ((kept.owner === null || kept.owner === owner) && kept.draft?.symbol && kept.form)
            return kept;
    } catch {
        // Kho bị chặn, hay chữ hỏng.
    }
    dropForm();
    return null;
}
