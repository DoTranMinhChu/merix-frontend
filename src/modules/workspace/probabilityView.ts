/**
 * Dựng HTML cho bảng dự báo, ô tóm tắt, khung độ tin cậy và ô xác suất gọn. Thuần chuỗi: không
 * chạm DOM, nên chạy được ở cả máy chủ (`ForecastBoard.astro`) lẫn trình duyệt (`asset.ts`) và
 * test được bằng giá trị cụ thể.
 *
 * Mục tiêu TUYỆT ĐỐI là cột chính. Mục tiêu tương đối là cột riêng có tên riêng — không bao giờ
 * dưới chữ "xác suất tăng". Xem `core/api/target.ts`.
 *
 * # Vì sao mọi hàm ở đây nhận `t`
 *
 * Chúng dựng chữ người dùng đọc, nên chúng là một phần của giao diện chứ không phải một tiện ích
 * thuần tuý. Giữ `t` ở tham số đầu — thay vì đọc một locale toàn cục — làm chúng vẫn test được
 * bằng một catalog cụ thể, và làm `astro check` chỉ ra ngay chỗ nào quên.
 */
import { outOfPopulationNoteHtml, reliabilityBinFor } from '../forecast/evidenceView';
import { escapeHtml as e, type SnapshotForecast } from '../../core/api/market';
import {
    classify,
    describeHorizon,
    pickHorizon,
    relativeHorizons,
    targetInfo,
    TARGET_ABSOLUTE,
    TARGET_RELATIVE_MARKET,
    TARGET_RELATIVE_SECTOR,
    type DisplayState,
    type ForecastLike,
} from '../../core/api/target';
import {
    abstainLabel,
    horizonLabel,
    requiresWarning,
    validationLabel,
    type HorizonForecast,
    type TargetDefinition,
    type ValidationStatus,
} from '../../core/api/types';
import type { Translate } from '../../core/i18n';
import { formatCount, formatFixed, formatProbabilityInt } from '../../core/i18n/format';
import { writeDate } from '../../terminal/i18n/dates';

/**
 * Ô xác suất gọn (hàng cổ phiếu, thẻ thị trường, ô ngành). `snapshot` chỉ mang mục tiêu tuyệt
 * đối; nếu backend trả mục tiêu khác thì KHÔNG hiện con số — thà trống còn hơn sai nhãn.
 * `upWord` (dải chỉ số: "khả năng tăng") đứng sau con số, chỉ khi có con số.
 */
export function compactProbabilityHtml(
    t: Translate,
    f: SnapshotForecast | null,
    upWord = '',
): string {
    // Hai trạng thái mà backend giữ riêng: không có dòng tuyệt đối (null) khác với dòng bị từ
    // chối. Khác nhau bằng CHỮ: dòng bị từ chối luôn kèm lý do, dòng vắng thì không có gì để nói.
    if (!f) {
        return `<span class="fc-state fc-none" title="${e(t('probability.noForecastTitle'))}">${e(t('probability.noForecast'))}</span>`;
    }
    if (f.targetDefinition !== TARGET_ABSOLUTE) {
        return `<span class="fc-state fc-refused">${e(t('probability.unknownTarget'))}</span>`;
    }
    // Bản thiết kế §10: bằng chứng nằm CẠNH con số — kể cả ở đây, nơi con số chỉ rộng một ô bảng.
    //
    // Người chủ quét danh sách TRƯỚC, và hành động theo một luật duy nhất ("bỏ qua dưới 70%, cân
    // nhắc trên 70%"). Một mã nhỏ đọc 72% ở đây mà không có dấu hiệu gì là một quyết định đã
    // xong trước khi trang chi tiết kịp nói "bằng chứng đo trên nhóm mã khác".
    //
    // Snapshot không chở nổi cả nhóm (một lượt gọi tới 100 dòng), nhưng nó chở một cờ — và cái
    // cờ đó ở đây thành một CÂU, không phải một màu. Dòng bị từ chối không có con số nên không
    // cần câu đó.
    const warning =
        classify(f).kind === 'refused'
            ? ''
            : outOfPopulationNoteHtml(t, f.evidence?.includesThisAsset);
    return cellHtml(t, f, upWord) + warning;
}

/** Từ khoá của mỗi mục tiêu trong catalog `forecast.*`. Thiếu một mục tiêu là lỗi biên dịch. */
type TargetWord = 'absolute' | 'market' | 'sector' | 'unknown';
const TARGET_WORD = {
    LOG_RETURN_ABSOLUTE_TOTAL_RETURN: 'absolute',
    LOG_RETURN_RELATIVE_TO_MARKET: 'market',
    LOG_RETURN_RELATIVE_TO_SECTOR: 'sector',
} as const satisfies Record<TargetDefinition, TargetWord>;
const wordOf = (definition: string): TargetWord =>
    (TARGET_WORD as Record<string, TargetWord | undefined>)[definition] ?? 'unknown';

/**
 * Số phần mười để nói ("Khoảng k/10 lần") và để tô vạch đo. Với 0 < p < 1 kẹp vào 1–9: con số %
 * đã kẹp 1–99% (`formatProbabilityInt`), câu và vạch không được nói "10/10" hay "0/10" cạnh nó.
 */
function tenths(p: number): number {
    const k = Math.round(p * 10);
    return p > 0 && p < 1 ? Math.min(9, Math.max(1, k)) : k;
}

/**
 * Trạng thái kiểm chứng cần lưu ý của một dòng `signal` / `no-signal`, hoặc `null`.
 *
 * `classify` gộp kiểm chứng sơ bộ vào "đã kiểm chứng"; chỉ kiểm chứng tiến cứu mới được miễn
 * cảnh báo (`requiresWarning`). Dòng sơ bộ vì thế mang nhãn của chính trạng thái ấy và một câu lưu ý.
 */
function preliminaryStatus(f: ForecastLike, s: DisplayState): ValidationStatus | null {
    if (s.kind !== 'signal' && s.kind !== 'no-signal') return null;
    const v = f.validationStatus ?? 'NOT_VALIDATED';
    return requiresWarning(v) ? v : null;
}

/**
 * Vạch đo 10 nấc, tô `tenths(p)` nấc. Chỉ để nhìn (`aria-hidden`): con số % đứng ngay cạnh.
 * `strong` (chỉ khi `signal`) tô màu nhấn; các trạng thái khác tô mờ. `null` là vạch rỗng.
 */
export function meterHtml(p: number | null, strong: boolean): string {
    const on = p === null || !Number.isFinite(p) ? 0 : tenths(p);
    const cells = Array.from({ length: 10 }, (_, i) => (i < on ? '<i class="on"></i>' : '<i></i>'));
    return `<span class="seg${strong ? '' : ' weak'}" aria-hidden="true">${cells.join('')}</span>`;
}

/**
 * Lời nhận định của một dòng, theo trạng thái — không có ngưỡng chọn tay nào: `classify` (tức
 * `noSignalBand`) quyết định, ở đây chỉ chọn chữ. Ba trạng thái yếu dùng chính nhãn trạng thái.
 */
export function summaryVerdict(t: Translate, f: ForecastLike): string {
    if (classify(f).kind !== 'signal') return describeHorizon(t, f).stateLabel;
    const w = wordOf(f.targetDefinition);
    // `signal` nghĩa là p cách 0,5 hơn một dải dương, nên p không thể bằng đúng 0,5.
    return f.probabilityUp! > 0.5 ? t(`forecast.leanUp.${w}`) : t(`forecast.leanNotUp.${w}`);
}

/** Một ô của bảng: vạch đo, % nguyên, nhãn; dòng bị từ chối kèm lý do. Vắng dòng thì "—". */
function cellHtml(t: Translate, f: ForecastLike | undefined, upWord = ''): string {
    if (!f) return `<span class="mute">${e(t('common.emptyValue'))}</span>`;
    const s = classify(f);
    const p = s.kind === 'refused' ? null : f.probabilityUp;
    const reason =
        s.kind === 'refused'
            ? ` <small class="mute">${e(describeHorizon(t, f).stateNote)}</small>`
            : '';
    const word = p !== null && upWord ? `<span class="mute">${e(upWord)}</span> ` : '';
    return `${meterHtml(p, s.kind === 'signal')} <b class="fc-num${s.kind === 'signal' ? '' : ' mute'}">${formatProbabilityInt(p)}</b> ${word}<span class="fc-state fc-${s.kind}">${e(summaryVerdict(t, f))}</span>${reason}`;
}

/** Cột của bảng: "Giá tăng" luôn có và đứng đầu; cột tương đối chỉ khi dữ liệu có. */
const COLUMNS = [
    [TARGET_ABSOLUTE, 'forecast.column.absolute'],
    [TARGET_RELATIVE_MARKET, 'forecast.column.market'],
    [TARGET_RELATIVE_SECTOR, 'forecast.column.sector'],
] as const;

/**
 * Bảng dự báo theo thời gian nắm giữ: một dòng mỗi kỳ hạn có mặt, ô đầu là nút chọn dòng.
 * Mục tiêu tương đối là cột riêng có tên riêng, không bao giờ nằm dưới chữ "tăng".
 */
export function forecastBoardHtml(
    t: Translate,
    forecasts: readonly HorizonForecast[],
    selected: number,
): string {
    const horizons = [...new Set(forecasts.map((f) => f.horizonSessions))].sort((a, b) => a - b);
    if (!horizons.length) return `<p class="mute">${e(t('forecast.empty'))}</p>`;
    const columns = COLUMNS.filter(
        ([d], i) => i === 0 || forecasts.some((f) => f.targetDefinition === d),
    );
    const head = columns.map(([, key]) => `<th scope="col" class="l">${e(t(key))}</th>`).join('');
    const rows = horizons
        .map((n) => {
            const on = n === selected;
            const cells = columns
                .map(([d]) => `<td class="l">${cellHtml(t, pickHorizon(forecasts, n, d))}</td>`)
                .join('');
            return `<tr aria-selected="${on}"><th scope="row"><button type="button" data-horizon="${n}" aria-pressed="${on}">${e(horizonLabel(t, n))}</button></th>${cells}</tr>`;
        })
        .join('');
    return `<table class="fc-board"><caption class="sr-only">${e(t('forecast.caption'))}</caption><thead><tr><th scope="col">${e(t('forecast.holdingColumn'))}</th>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

/**
 * Dòng mà ô tóm tắt và khung độ tin cậy nói tới: dòng tuyệt đối, trừ khi nó bị từ chối (hoặc
 * vắng) mà có một dòng tương đối có số — khi đó là dòng tương đối ấy, và ô tóm tắt gọi tên nó.
 */
export function focusRow(
    forecasts: readonly HorizonForecast[],
    horizon: number,
): HorizonForecast | undefined {
    const abs = pickHorizon(forecasts, horizon);
    if (abs && classify(abs).kind !== 'refused') return abs;
    const relative = relativeHorizons(forecasts, horizon);
    return relative.find((r) => classify(r).kind !== 'refused') ?? abs ?? relative[0];
}

/** Ô tóm tắt dưới bảng, cho dòng đang chọn. */
export function forecastSummaryHtml(
    t: Translate,
    forecasts: readonly HorizonForecast[],
    horizon: number,
): string {
    const f = focusRow(forecasts, horizon);
    if (!f) return `<p class="mute">${e(t('probability.noResultForHorizon'))}</p>`;
    const s = classify(f);
    const relative = f.targetDefinition !== TARGET_ABSOLUTE;
    const about = relative ? ` · ${e(targetInfo(t, f.targetDefinition).name)}` : '';
    let html = `<span class="mute">${e(t('forecast.holding', horizonLabel(t, horizon)))}${about}</span>`;
    html += `<span><strong class="v">${e(summaryVerdict(t, f))}</strong>`;
    if (s.kind !== 'refused') {
        html += ` <b class="fc-num${s.kind === 'signal' ? '' : ' mute'}">${formatProbabilityInt(f.probabilityUp)}</b>`;
    }
    if (s.kind === 'no-basis')
        html += ` <span class="tag tag-test">${e(t('forecast.trial'))}</span>`;
    html += '</span>';
    html +=
        s.kind === 'refused'
            ? `<span>${e(t('forecast.because', describeHorizon(t, f).stateNote))}</span>`
            : `<span>${e(t(`forecast.often.${wordOf(f.targetDefinition)}`, tenths(f.probabilityUp!)))}</span>`;
    if (relative) {
        const abs = pickHorizon(forecasts, horizon);
        const note = abs
            ? t('forecast.absoluteRefused', abstainLabel(t, abs.abstainReason))
            : t('forecast.absoluteMissing');
        html += `<span class="mute">${e(note)}</span>`;
    }
    if (preliminaryStatus(f, s))
        html += `<span class="mute">${e(t('reliability.preliminary'))}</span>`;
    return `<div class="fc-sum">${html}</div>`;
}

/** Một thanh của khung độ tin cậy. `width` là phần trăm 0–100. */
function barHtml(label: string, width: number, value: string, css: string): string {
    return `<div class="cal ${css}"><span>${e(label)}</span><div class="b"><i style="width:${width.toFixed(0)}%"></i></div><b>${e(value)}</b></div>`;
}

/** Khung "Độ tin cậy" của dòng đang chọn. Bằng chứng là của CHÍNH dòng đó, không mượn dòng khác. */
export function reliabilityPanelHtml(t: Translate, f: HorizonForecast): string {
    const s = classify(f);
    const ev = f.evidence;
    // Dòng tương đối phải gọi tên mục tiêu, kẻo "vượt ngành" bị đọc thành "giá tăng".
    const about =
        f.targetDefinition === TARGET_ABSOLUTE
            ? ''
            : `<span class="mute">${e(targetInfo(t, f.targetDefinition).name)} · </span>`;
    const weak = preliminaryStatus(f, s);
    const level = weak ? validationLabel(t, weak) : t(`reliability.level.${s.kind}`);
    let html = `<p>${about}<span class="tag ${s.kind === 'no-basis' ? 'tag-test' : 'tag-none'}">${e(level)}</span></p>`;
    if (!ev) {
        html += `<p>${e(t('reliability.notMeasured'))}</p>`;
    } else if (s.kind !== 'refused') {
        const bin = reliabilityBinFor(ev.reliabilityBins, f.probabilityUp!);
        if (!bin || bin.n === 0) {
            html += `<p class="mute">${e(t('reliability.noCases'))}</p>`;
        } else if (bin.observedRate === null) {
            html += `<p class="mute">${e(t('evidence.binNoRate', bin.n))}</p>`;
        } else {
            const said = `${Math.round(bin.pLow * 100)}–${Math.round(bin.pHigh * 100)}%`;
            html +=
                `<p class="mute">${e(t('reliability.intro'))}</p>` +
                barHtml(t('reliability.said'), ((bin.pLow + bin.pHigh) / 2) * 100, said, 'said') +
                barHtml(
                    t('reliability.happened'),
                    bin.observedRate * 100,
                    formatProbabilityInt(bin.observedRate),
                    'real',
                ) +
                `<p class="mute">${e(t('reliability.cases', formatCount(t.locale, bin.n), formatCount(t.locale, ev.population.assetCount)))}</p>`;
        }
    }
    html += `<p>${e(t(`reliability.conclusion.${s.kind}`))}</p>`;
    if (weak) html += `<p>${e(t('reliability.preliminary'))}</p>`;
    html += outOfPopulationNoteHtml(t, ev?.population.includesThisAsset);
    const pct = (v: number | null | undefined) =>
        v == null ? t('common.emptyValue') : `${formatFixed(t.locale, v, 1)}%`;
    const date = (iso: string | null | undefined) =>
        iso ? writeDate(iso, t.locale) : t('common.emptyValue');
    const rows: [string, string][] = [
        [t('reliability.tech.skill'), pct(ev?.brierSkill)],
        [
            t('reliability.tech.ci'),
            ev?.ciLow == null || ev.ciHigh == null
                ? t('common.emptyValue')
                : `${pct(ev.ciLow)} … ${pct(ev.ciHigh)}`,
        ],
        [
            t('reliability.tech.scored'),
            ev ? formatCount(t.locale, ev.scoredCount) : t('common.emptyValue'),
        ],
        [
            t('reliability.tech.independent'),
            ev?.independentSessions == null
                ? t('common.emptyValue')
                : formatCount(t.locale, ev.independentSessions),
        ],
        [
            t('reliability.tech.period'),
            ev ? `${date(ev.population.from)} → ${date(ev.population.to)}` : t('common.emptyValue'),
        ],
        [t('reliability.tech.dataThrough'), date(f.dataThrough)],
        [
            t('reliability.tech.targetDate'),
            // Không có dự báo thì không có phiên mục tiêu, dù backend còn giữ ngày của dòng đó.
            s.kind === 'refused' || !f.targetDate
                ? t('common.emptyValue')
                : f.targetDateProjected
                  ? t('reliability.tech.about', date(f.targetDate))
                  : date(f.targetDate),
        ],
    ];
    const body = rows
        .map(([k, v]) => `<tr><th scope="row" class="l">${e(k)}</th><td>${e(v)}</td></tr>`)
        .join('');
    html += `<details class="fc-tech"><summary>${e(t('reliability.tech.summary'))}</summary><table><caption>${e(t('reliability.tech.caption'))}</caption><tbody>${body}</tbody></table></details>`;
    return html;
}
