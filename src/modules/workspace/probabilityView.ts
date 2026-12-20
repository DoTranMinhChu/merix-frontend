/**
 * Dựng HTML cho khối xác suất. Thuần chuỗi: không chạm DOM, nên chạy được ở cả máy chủ
 * (`Probability.astro`) lẫn trình duyệt (`charts.ts`) và test được bằng giá trị cụ thể.
 *
 * Mục tiêu TUYỆT ĐỐI là khung chính. Mục tiêu tương đối chỉ hiện trong khối `relative-block`
 * riêng, với huy hiệu riêng — không bao giờ dưới chữ "xác suất tăng". Xem `core/api/target.ts`.
 *
 * # Vì sao mọi hàm ở đây nhận `t`
 *
 * Chúng dựng chữ người dùng đọc, nên chúng là một phần của giao diện chứ không phải một tiện ích
 * thuần tuý. Giữ `t` ở tham số đầu — thay vì đọc một locale toàn cục — làm chúng vẫn test được
 * bằng một catalog cụ thể, và làm `astro check` chỉ ra ngay chỗ nào quên.
 */
import {
    evidenceBlockHtml,
    outOfPopulationNoteHtml,
    reliabilityBinFor,
} from '../forecast/evidenceView';
import { escapeHtml as e, percent, stale, type SnapshotForecast } from '../../core/api/market';
import {
    classify,
    describeHorizon,
    pickHorizon,
    relativeHorizons,
    targetInfo,
    TARGET_ABSOLUTE,
    TARGET_RELATIVE_MARKET,
    TARGET_RELATIVE_SECTOR,
    type ForecastLike,
    type HorizonView,
} from '../../core/api/target';
import {
    abstainLabel,
    horizonLabel,
    validationLabel,
    type ForecastResponse,
    type HorizonForecast,
    type TargetDefinition,
    type ValidationStatus,
} from '../../core/api/types';
import type { Translate } from '../../core/i18n';
import { formatCount, formatDate, formatFixed, formatProbabilityInt } from '../../core/i18n/format';

const badge = (v: HorizonView) =>
    `<span class="target-badge ${v.target.css}" title="${e(v.target.question)}">${e(v.target.name)}</span>`;

function gauge(t: Translate, p: number, v: HorizonView) {
    return `<div class="probability-gauge"><svg viewBox="0 0 250 145" aria-hidden="true"><path d="M25 125 A100 100 0 0 1 225 125" class="gauge-track"/><path d="M25 125 A100 100 0 0 1 225 125" class="gauge-value" pathLength="100" stroke-dasharray="${p * 100} 100"/><text x="18" y="144">0%</text><text x="209" y="144">100%</text></svg><div><span>${percent(p)}</span><small>${e(v.headline)}</small></div></div><div class="probability-breakdown"><span>${e(t('probability.up'))} <strong>${percent(p)}</strong></span><span>${e(v.complementLabel)} <strong>${e(v.complementText ?? '—')}</strong></span></div>`;
}

/** Khung chính của một dòng, theo trạng thái. Chỉ gọi cho mục tiêu TUYỆT ĐỐI (đồng hồ nói "Tăng"). */
function mainBlock(t: Translate, h: HorizonForecast, fallback: ValidationStatus): string {
    const v = describeHorizon(t, h, fallback);
    switch (v.state.kind) {
        case 'signal':
            return gauge(t, h.probabilityUp!, v);
        case 'refused':
            return `<p class="panel-empty state-refused"><strong>${e(v.stateLabel)}</strong><br>${e(v.stateNote)}</p>`;
        default:
            // Có con số nhưng không được để nó trông như một dự báo: không đồng hồ, số làm mờ.
            return `<div class="state-block state-${v.state.kind}"><strong>${e(v.stateLabel)}</strong><p>${e(v.stateNote)}</p><small>${e(t('probability.modelSays'))} <span class="state-number">${e(v.valueText ?? '—')}</span> (${e(v.headline.toLowerCase())})</small></div>`;
    }
}

function relativeBlock(t: Translate, rows: HorizonForecast[], fallback: ValidationStatus): string {
    if (!rows.length) return '';
    const items = rows
        .map((h) => {
            const v = describeHorizon(t, h, fallback);
            const body =
                v.state.kind === 'signal'
                    ? `${e(v.headline)} <strong>${e(v.valueText ?? '—')}</strong>`
                    : `<strong>${e(v.stateLabel)}</strong> <small>${e(v.stateNote)}${v.state.kind === 'refused' ? '' : ` (${e(v.valueText ?? '—')})`}</small>`;
            return `<li class="target-row state-${v.state.kind}">${badge(v)}<span>${body}</span></li>`;
        })
        .join('');
    return `<section class="relative-block" aria-label="${e(t('relative.sectionLabel'))}"><h3>${e(t('relative.heading'))}</h3><p class="muted">${e(t('relative.note'))}</p><ul>${items}</ul></section>`;
}

function modelNote(t: Translate, validation: ValidationStatus): string {
    return validation === 'VALIDATED_PROSPECTIVE'
        ? t('model.noteValidated')
        : validation === 'BASELINE_ONLY'
          ? t('model.noteBaselineOnly')
          : t('model.noteUnvalidated');
}

/**
 * Nội dung `#probability-body`. `forecast = null` kèm `error` là trạng thái đang tải / lỗi.
 * `withDetailLink`: thêm liên kết "Xem đủ 5 kỳ hạn" (trang tổng quan có, trang chi tiết không).
 */
export function probabilityBodyHtml(
    t: Translate,
    forecast: ForecastResponse | null,
    horizon: number,
    error?: string,
    withDetailLink = true,
): string {
    const abs = forecast ? pickHorizon(forecast.horizons, horizon, TARGET_ABSOLUTE) : undefined;
    const fallback = forecast?.validationStatus ?? 'NOT_VALIDATED';
    let html: string;
    if (abs) {
        const v = describeHorizon(t, abs, fallback);
        // Bằng chứng đi NGAY SAU con số, trong cùng một khối, trước mọi thứ khác. Bản thiết kế
        // §10: cạnh con số, không ở trang khác — và không ở cuối trang, nơi không ai cuộn tới.
        html = `<p class="target-line">${badge(v)}<small>${e(v.target.question)}</small></p>${mainBlock(t, abs, fallback)}${evidenceBlockHtml(t, abs.evidence)}`;
    } else {
        const fallbackText = forecast
            ? t('probability.noAbsoluteForHorizon')
            : t('probability.noResultForHorizon');
        html = `<p class="panel-empty">${e(error ?? fallbackText)}</p>`;
    }
    if (!forecast) return html;
    html += relativeBlock(t, relativeHorizons(forecast.horizons, horizon), fallback);
    const validation = abs?.validationStatus ?? forecast.validationStatus;
    const through = abs?.dataThrough ?? forecast.dataThrough;
    const old = stale(through) || abs?.predictionStatus === 'STALE';
    const detailLink = withDetailLink
        ? `<br><a href="/asset/${encodeURIComponent(forecast.asset.symbol)}">${e(t('probability.seeAllHorizons'))}</a>`
        : '';
    html +=
        `<div class="model-note"><div><strong>${e(validationLabel(t, validation))}</strong>` +
        `<p>${e(modelNote(t, validation))}</p></div></div>` +
        `<p class="probability-meta">${e(t('probability.dataThrough', through))}` +
        `${old ? ` · ${e(t('probability.stale'))}` : ''}<br>` +
        `${e(t('probability.model', abs?.modelVersion ?? forecast.modelVersion))}<br>` +
        `${e(t('probability.targetSession', abs?.targetDate ?? t('probability.notDetermined')))}` +
        `${detailLink}</p>`;
    return html;
}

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
 * Vạch đo 10 nấc, tô `round(p·10)` nấc. Chỉ để nhìn (`aria-hidden`): con số % đứng ngay cạnh.
 * `strong` (chỉ khi `signal`) tô màu nhấn; các trạng thái khác tô mờ. `null` là vạch rỗng.
 */
export function meterHtml(p: number | null, strong: boolean): string {
    const on = p === null || !Number.isFinite(p) ? 0 : Math.round(p * 10);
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
        s.kind === 'refused' ? ` <small class="mute">${e(abstainLabel(t, s.reason))}</small>` : '';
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
            ? `<span>${e(t('forecast.because', abstainLabel(t, s.reason)))}</span>`
            : `<span>${e(t(`forecast.often.${wordOf(f.targetDefinition)}`, Math.round(f.probabilityUp! * 10)))}</span>`;
    if (relative) {
        const abs = pickHorizon(forecasts, horizon);
        const note = abs
            ? t('forecast.absoluteRefused', abstainLabel(t, abs.abstainReason))
            : t('forecast.absoluteMissing');
        html += `<span class="mute">${e(note)}</span>`;
    }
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
    let html = `<p>${about}<span class="tag ${s.kind === 'no-basis' ? 'tag-test' : 'tag-none'}">${e(t(`reliability.level.${s.kind}`))}</span></p>`;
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
    html += outOfPopulationNoteHtml(t, ev?.population.includesThisAsset);
    const pct = (v: number | null | undefined) =>
        v == null ? t('common.emptyValue') : `${formatFixed(t.locale, v, 1)}%`;
    const date = (iso: string | null | undefined) =>
        formatDate(t.locale, iso) ?? t('common.emptyValue');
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
        [t('reliability.tech.targetDate'), date(f.targetDate)],
    ];
    const body = rows
        .map(([k, v]) => `<tr><th scope="row" class="l">${e(k)}</th><td>${e(v)}</td></tr>`)
        .join('');
    html += `<details class="fc-tech"><summary>${e(t('reliability.tech.summary'))}</summary><table><caption>${e(t('reliability.tech.caption'))}</caption><tbody>${body}</tbody></table></details>`;
    return html;
}
