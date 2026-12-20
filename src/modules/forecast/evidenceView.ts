/**
 * Khối bằng chứng về CẠNH con số (bản thiết kế §10).
 *
 * # Vì sao nó không phải một trang riêng
 *
 * Một con số mà bằng chứng của nó cách một cú nhấp chuột là một con số người ta hành động theo
 * MÀ KHÔNG đọc bằng chứng. Chủ sở hữu của hệ thống này hành động theo một luật: bỏ qua dưới 70%,
 * cân nhắc trên 70%. Nếu "70%" và "đo trên 100 mã khác, trong ba năm khác, với 11 quan sát độc
 * lập" không nằm cạnh nhau trên màn hình thì chỉ con số đầu tiên được đọc.
 *
 * # Thuần chuỗi, không chạm DOM
 *
 * Cùng lý do với `workspace/probabilityView.ts`: chạy được cả ở máy chủ (SSR) lẫn trình duyệt
 * (vẽ lại khi đổi kỳ hạn), và test được bằng giá trị cụ thể.
 */
import { escapeHtml as e } from '../../core/api/market';
import type { HorizonEvidence, ReliabilityBin } from '../../core/api/types';
import type { Translate } from '../../core/i18n';
import { formatFixed } from '../../core/i18n/format';

/** Nhãn của một ô, cùng dạng với `data-bin`: `"0.7-0.8"`. */
function binKey(b: ReliabilityBin): string {
    return `${b.pLow.toFixed(1)}-${b.pHigh.toFixed(1)}`;
}

const FRAME = { w: 260, h: 160, pad: 24 };

/**
 * Đường hiệu chỉnh: trục ngang là xác suất mô hình nói, trục đứng là tần suất tăng THẬT.
 *
 * # Ô rỗng vẽ là ô rỗng (Trọng tâm rà soát #4)
 *
 * `n === 0` nghĩa là chưa đo được gì trong ô đó. Ô như vậy:
 *
 * - KHÔNG có `<circle>` — không có điểm nào để vẽ;
 * - KHÔNG có `data-rate` — không có tỷ lệ nào để nói;
 * - mang `data-empty="true"` để người đọc (và test) gọi tên được nó.
 *
 * Và không có `<polyline>` nối các điểm: một đường liền nét đi qua ô rỗng là một con số bịa ra
 * cho hình vẽ đẹp hơn, đúng ở chỗ người đọc tin nhất. Các điểm đứng riêng từng cái.
 */
export function reliabilityCurveHtml(t: Translate, bins: readonly ReliabilityBin[]): string {
    const { w, h, pad } = FRAME;
    const x = (p: number) => pad + p * (w - 2 * pad);
    const y = (p: number) => h - pad - p * (h - 2 * pad);
    const nMax = Math.max(1, ...bins.map((b) => b.n));

    const marks = bins
        .map((b) => {
            const middle = (b.pLow + b.pHigh) / 2;
            const empty = b.n === 0 || b.observedRate === null;
            // NHÃN phải rẽ theo CÙNG `empty` với cái điểm. Rẽ theo `b.n === 0` một mình thì một
            // ô có `n > 0` nhưng `observedRate === null` — backend cho phép, vì
            // `avg(realized_label)` có thể là NULL — đọc ra `null * 100` và tooltip nói
            // "40 lần chấm, thực tế tăng 0,0%": đúng một con số bịa, ở đúng chỗ người đọc tin
            // nhất. Một `empty`, hai chỗ dùng.
            const label = `${binKey(b)}: ${
                empty
                    ? b.n === 0
                        ? t('evidence.binNoScores')
                        : t('evidence.binNoRate', b.n)
                    : t('evidence.binRate', b.n, formatFixed(t.locale, b.observedRate! * 100, 1))
            }`;
            // Vạch dày cho biết ô này nặng bao nhiêu — ô rỗng có vạch cao 0, tức không có vạch.
            const height = (b.n / nMax) * 8;
            const bar =
                b.n === 0
                    ? ''
                    : `<rect x="${(x(b.pLow) + 1).toFixed(1)}" y="${(h - pad - height).toFixed(1)}" width="${(x(b.pHigh) - x(b.pLow) - 2).toFixed(1)}" height="${height.toFixed(1)}" class="reliability-weight"/>`;
            const dot = empty
                ? ''
                : `<circle cx="${x(middle).toFixed(1)}" cy="${y(b.observedRate!).toFixed(1)}" r="3.5" class="reliability-dot"/>`;
            return `<g data-bin="${binKey(b)}" data-empty="${empty}"${empty ? '' : ` data-rate="${b.observedRate}"`} class="reliability-bin"><title>${e(label)}</title>${bar}${dot}</g>`;
        })
        .join('');

    const filled = bins.filter((b) => b.n > 0).length;
    return `<figure class="reliability" data-filled-bins="${filled}"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${e(t('evidence.curveAria', filled, bins.length))}"><line x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(1)}" class="reliability-ideal"/><line x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(0)}" class="reliability-axis"/><line x1="${x(0)}" y1="${y(0)}" x2="${x(0)}" y2="${y(1)}" class="reliability-axis"/>${marks}</svg><figcaption>${e(t('evidence.curveCaptionHead'))} <strong>${filled}/${bins.length}</strong> ${e(t('evidence.curveCaptionTail'))}</figcaption></figure>`;
}

/**
 * Câu cảnh báo gọn "bằng chứng không nói về mã này", cho những chỗ không chở nổi cả khối.
 *
 * Trả chuỗi rỗng khi mã CÓ trong nhóm đã đo, và khi **chưa biết** (`null`/vắng): một màn hình
 * chưa biết thì không được nói chắc theo chiều nào.
 *
 * Đây là một CÂU, không phải một màu. Trang danh sách là nơi người chủ quét trước và hành động
 * theo một luật duy nhất; một sắc đỏ nhạt ở đó không phải lời cảnh báo, nó là trang trí.
 */
export function outOfPopulationNoteHtml(
    t: Translate,
    includes: boolean | null | undefined,
): string {
    if (includes !== false) return '';
    return `<small class="evidence-warning" data-in-population="false">${e(t('evidence.shortWarning'))}</small>`;
}

/**
 * Ô "bằng chứng" của bảng năm kỳ hạn: khoảng skill, số quan sát độc lập, nhóm mã, cảnh báo.
 *
 * Nằm ở đây chứ không trong `ForecastTable.astro` vì một biểu thức trong template `.astro`
 * không có chỗ nào kiểm được — và chính ô này là chỗ một dòng "chưa đo" có thể lặng lẽ mượn số
 * của dòng bên cạnh.
 */
export function evidenceCellHtml(t: Translate, ev: HorizonEvidence | null | undefined): string {
    if (!ev) return `<span class="evidence-not-measured">${e(t('evidence.notMeasured'))}</span>`;
    const p = ev.population;
    const sessions = ev.independentSessions === null ? '—' : `${ev.independentSessions}`;
    return (
        `<span class="tabular-nums">${formatFixed(t.locale, ev.ciLow)}% … ${formatFixed(t.locale, ev.ciHigh)}%</span>` +
        `<small class="table-status-date">${e(t('evidence.summary', sessions, p.assetCount, p.from, p.to))}</small>` +
        outOfPopulationNoteHtml(t, p.includesThisAsset)
    );
}

/**
 * Khối bằng chứng đầy đủ, cho trang chi tiết một mã.
 *
 * `evidence = null` KHÔNG được vẽ một đường cong rỗng trông như thật: nó nói thẳng là chưa có.
 */
export function evidenceBlockHtml(t: Translate, ev: HorizonEvidence | null | undefined): string {
    if (!ev) {
        return `<section class="evidence evidence-empty" aria-label="${e(t('evidence.label'))}"><h3>${e(t('evidence.heading'))}</h3><p class="panel-empty">${e(t('evidence.none'))}</p></section>`;
    }
    const p = ev.population;
    // Hai câu này chứa `<strong>` có chủ ý, nên chúng KHÔNG đi qua `escapeHtml`. Chúng là hằng
    // trong catalog, không mang dữ liệu nào từ backend — khác với `evidence.scope` bên dưới, nơi
    // mọi tham số đều được thoát trước khi nhúng.
    const populationNote = p.includesThisAsset
        ? `<p class="evidence-population" data-in-population="true">${t('evidence.inPopulation')}</p>`
        : `<p class="evidence-population evidence-warning" data-in-population="false">${t('evidence.outOfPopulation')}</p>`;

    const sessions = ev.independentSessions === null ? '—' : `${ev.independentSessions}`;
    const scope = t(
        'evidence.scope',
        p.assetCount,
        e(p.assetLevel),
        e(p.from),
        e(p.to),
        e(ev.period),
    );
    const ciNote = t(
        'evidence.ciNote',
        formatFixed(t.locale, ev.ciLow),
        formatFixed(t.locale, ev.ciHigh),
        ev.trialsBefore,
    );

    return `<section class="evidence" aria-label="${e(t('evidence.label'))}"><h3>${e(t('evidence.headingThisHorizon'))}</h3>
<p class="evidence-scope">${scope}</p>
${populationNote}
<dl class="evidence-figures"><div><dt>${e(t('evidence.brierSkill'))}</dt><dd>${formatFixed(t.locale, ev.brierSkill)}% <small>${e(ciNote)}</small></dd></div><div><dt>${e(t('evidence.independentSessions'))}</dt><dd>${sessions} <small>${e(t('evidence.isTheEvidence'))}</small></dd></div><div><dt>${e(t('evidence.scoredCount'))}</dt><dd>${ev.scoredCount} <small>${t('evidence.scoredNotEvidence')}</small></dd></div></dl>
${reliabilityCurveHtml(t, ev.reliabilityBins)}</section>`;
}

/** Ô hiệu chỉnh chứa `p` (`pLow <= p < pHigh`); `p = 1` rơi vào ô có `pHigh` bằng 1. Ô `n = 0` vẫn trả về. */
export function reliabilityBinFor(
    bins: readonly ReliabilityBin[],
    p: number,
): ReliabilityBin | null {
    return bins.find((b) => (p >= b.pLow && p < b.pHigh) || (p === 1 && b.pHigh === 1)) ?? null;
}
