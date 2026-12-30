/**
 * Dựng HTML cho ngăn dự báo và ô xác suất gọn. Thuần chuỗi: không chạm DOM, nên chạy được ở cả
 * máy chủ lẫn trình duyệt và test được bằng giá trị cụ thể.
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
    DEFAULT_HORIZON,
    describeHorizon,
    pickHorizon,
    TARGET_ABSOLUTE,
    TARGET_RELATIVE_MARKET,
    TARGET_RELATIVE_SECTOR,
    type ForecastLike,
} from '../../core/api/target';
import {
    abstainLabel,
    horizonLabel,
    requiresWarning,
    type HorizonForecast,
    type TargetDefinition,
} from '../../core/api/types';
import type { Translate } from '../../core/i18n';
import { formatProbabilityInt } from '../../core/i18n/format';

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

/** Cột của bảng: khả năng giá tăng luôn có và đứng đầu; cột tương đối chỉ khi dữ liệu có. */
const COLUMNS = [
    [TARGET_ABSOLUTE, 'forecast.column.absoluteHtml'],
    [TARGET_RELATIVE_MARKET, 'forecast.column.marketHtml'],
    [TARGET_RELATIVE_SECTOR, 'forecast.column.sectorHtml'],
] as const;

/** Kỳ dài hơn chừng này (1 năm) chỉ có dòng khi có số: hiện nó rỗng quanh năm thì không nói gì. */
const MAX_EMPTY_HORIZON = 63;

const count = new Intl.NumberFormat('en-US');

/** "những lần trước đưa ra 40–50% cho 1 tuần, giá tăng thật 48% số lần (8,188 lần)", hay `null` khi chưa đo. */
function measuredText(t: Translate, f: HorizonForecast): string | null {
    const bin = f.evidence && reliabilityBinFor(f.evidence.reliabilityBins, f.probabilityUp!);
    const word = wordOf(f.targetDefinition);
    if (!bin?.n || bin.observedRate === null || word === 'unknown') return null;
    return t(
        `forecast.measured.${word}`,
        `${Math.round(bin.pLow * 100)}–${Math.round(bin.pHigh * 100)}%`,
        horizonLabel(t, f.horizonSessions),
        formatProbabilityInt(bin.observedRate),
        count.format(bin.n),
    );
}

/**
 * Ngăn dự báo: một dòng mỗi kỳ, một cột mỗi câu hỏi, rồi một đoạn nói các con số ấy đáng tin tới đâu.
 *
 * Đoạn văn theo ô YẾU NHẤT của bảng: còn một ô chưa đủ cơ sở thì cả bảng là thử nghiệm. Kết quả đo là
 * của chính một ô trong bảng (ưu tiên giá tăng trong 1 tuần), không mượn của ô khác. Ô bị từ chối là
 * `–` và lý do đứng ngay dưới bảng.
 */
export function forecastPanelHtml(t: Translate, forecasts: readonly HorizonForecast[]): string {
    const known = forecasts.filter((f) => wordOf(f.targetDefinition) !== 'unknown');
    if (!known.length) return `<p class="empty">${e(t('forecast.empty'))}</p>`;
    const refused = known.filter((f) => classify(f).kind === 'refused');
    const given = known.filter((f) => !refused.includes(f));
    const reasons = (of: readonly HorizonForecast[]) =>
        [
            ...new Set(
                of.map((f) =>
                    abstainLabel(t, f.abstainReason, f.targetDefinition !== TARGET_ABSOLUTE),
                ),
            ),
        ].join('; ');
    if (!given.length)
        return `<p class="empty">${e(t('asset.noForecast'))} ${e(t('forecast.because', reasons(refused)))}</p>`;

    const horizons = [...new Set(known.map((f) => f.horizonSessions))]
        .filter((n) => n <= MAX_EMPTY_HORIZON || given.some((f) => f.horizonSessions === n))
        .sort((a, b) => a - b);
    const columns = COLUMNS.filter(
        ([d], i) => i === 0 || known.some((f) => f.targetDefinition === d),
    );
    const cell = (f: HorizonForecast | undefined) =>
        f && given.includes(f) ? formatProbabilityInt(f.probabilityUp) : '–';
    const rows = horizons.map(
        (n) =>
            `<tr><th scope="row" class="l" title="${e(t('horizon.sessions', n))}">${e(horizonLabel(t, n))}</th>` +
            columns.map(([d]) => `<td>${cell(pickHorizon(known, n, d))}</td>`).join('') +
            '</tr>',
    );
    let html =
        `<table class="grid-table" data-table="forecast"><thead><tr><th scope="col" class="l">${e(t('forecast.within'))}</th>` +
        columns.map(([, key]) => `<th scope="col">${t(key)}</th>`).join('') +
        `</tr></thead><tbody>${rows.join('')}</tbody></table>`;
    const unseen = refused.filter((f) => horizons.includes(f.horizonSessions));
    if (unseen.length) html += `<p>${e(t('forecast.refused', reasons(unseen)))}</p>`;

    const weakest = (['no-basis', 'no-signal', 'signal'] as const).find((kind) =>
        given.some((f) => classify(f).kind === kind),
    )!;
    // Giá tăng trước, 1 tuần trước.
    const order = (f: HorizonForecast) =>
        COLUMNS.findIndex(([d]) => d === f.targetDefinition) * 1000 +
        (f.horizonSessions === DEFAULT_HORIZON ? 0 : f.horizonSessions);
    const measured = given
        .filter((f) => classify(f).kind === weakest)
        .sort((a, b) => order(a) - order(b))
        .map((f) => measuredText(t, f))
        .find((text) => text !== null);
    html += '<p>';
    if (weakest === 'no-basis')
        html +=
            `<b>${e(t('forecast.trial'))}.</b> ${e(t('forecast.unproven'))}` +
            (measured ? `: ${e(measured)}.` : `, ${e(t('forecast.unmeasured'))}.`);
    else
        html +=
            e(t(`reliability.conclusion.${weakest}`)) +
            (measured ? ` ${e(t('forecast.past'))}: ${e(measured)}.` : '');
    // `classify` gộp kiểm chứng sơ bộ vào "đã kiểm chứng"; chỉ kiểm chứng tiến cứu mới khỏi cảnh báo.
    if (
        given.some(
            (f) =>
                classify(f).kind !== 'no-basis' &&
                requiresWarning(f.validationStatus ?? 'NOT_VALIDATED'),
        )
    )
        html += ` ${e(t('reliability.preliminary'))}`;
    html += '</p>';
    if (given.some((f) => f.evidence?.population.includesThisAsset === false))
        html += `<p>${outOfPopulationNoteHtml(t, false)}</p>`;
    return html;
}
