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
import { evidenceBlockHtml, outOfPopulationNoteHtml } from '../forecast/evidenceView';
import { escapeHtml as e, percent, stale, type SnapshotForecast } from '../../core/api/market';
import {
    describeHorizon,
    pickHorizon,
    relativeHorizons,
    TARGET_ABSOLUTE,
    type HorizonView,
} from '../../core/api/target';
import {
    validationLabel,
    type ForecastResponse,
    type HorizonForecast,
    type ValidationStatus,
} from '../../core/api/types';
import type { Translate } from '../../core/i18n';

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
 */
export function compactProbabilityHtml(t: Translate, f: SnapshotForecast | null): string {
    // Hai trạng thái mà backend giữ riêng: không có dòng tuyệt đối (null) khác với dòng bị từ
    // chối. Khác nhau bằng CHỮ (màu không phải sự khác biệt mà người đọc gọi tên được).
    if (!f) {
        return `<span class="state-label state-none" title="${e(t('probability.noForecastTitle'))}">${e(t('probability.noForecast'))}</span>`;
    }
    if (f.targetDefinition !== TARGET_ABSOLUTE) {
        return `<span class="state-label state-refused">${e(t('probability.unknownTarget'))}</span>`;
    }
    const v = describeHorizon(t, f);
    // Bản thiết kế §10: bằng chứng nằm CẠNH con số — kể cả ở đây, nơi con số chỉ rộng một ô bảng.
    //
    // Người chủ quét danh sách TRƯỚC, và hành động theo một luật duy nhất ("bỏ qua dưới 70%, cân
    // nhắc trên 70%"). Một mã nhỏ đọc 72% ở đây mà không có dấu hiệu gì là một quyết định đã
    // xong trước khi trang chi tiết kịp nói "bằng chứng đo trên nhóm mã khác".
    //
    // Snapshot không chở nổi cả nhóm (một lượt gọi tới 100 dòng), nhưng nó chở một cờ — và cái
    // cờ đó ở đây thành một CÂU, không phải một màu.
    const warning = outOfPopulationNoteHtml(t, f.evidence?.includesThisAsset);
    switch (v.state.kind) {
        case 'refused':
            return `<span class="state-label state-refused" title="${e(v.stateNote)}">${e(v.stateLabel)}</span><small class="state-number">${e(v.stateNote)}</small>`;
        case 'signal':
            return `<strong class="table-probability${f.probabilityUp! < 0.5 ? ' negative' : ''}">${e(v.valueText ?? '—')}</strong>${warning}`;
        default:
            return `<span class="state-label state-${v.state.kind}">${e(v.stateLabel)}</span><small class="state-number">${e(v.valueText ?? '—')}</small>${warning}`;
    }
}
