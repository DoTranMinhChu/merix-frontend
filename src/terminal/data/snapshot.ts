/**
 * Ảnh chụp biểu đồ: ảnh của engine thêm dải tiêu đề (chú giải là DOM nên không vào ảnh), rồi tải
 * xuống hay chép vào clipboard. Không `fetch(dataURL)`: CSP `connect-src` chặn.
 */
import { useTranslations, type Locale } from '@core/i18n';
import type { ChartCell } from '../chartCell';
import { formatTimeframe } from '../components/IntervalEntry';
import type { TerminalKey, TerminalT } from '../i18n';
import '../i18n/vi-panels';
import type { ChartSlot } from '../workspace/storage';
import { dayOf } from './merixBars';
import { writeDate } from './navigation';

const STRIP = 28;

/** `scale`: điểm ảnh trên mỗi điểm CSS của ảnh engine, để dải và chữ không bé đi trên màn nét cao. */
export function snapshotCanvas(
    chartImage: HTMLCanvasElement | HTMLImageElement,
    title: string,
    brand: string,
    scale = 1,
): HTMLCanvasElement {
    const strip = Math.round(STRIP * scale);
    const canvas = document.createElement('canvas');
    canvas.width = chartImage.width;
    canvas.height = chartImage.height + strip;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d unavailable');
    const theme = getComputedStyle(document.documentElement);
    ctx.fillStyle = theme.getPropertyValue('--color-panel').trim() || '#131b26';
    ctx.fillRect(0, 0, canvas.width, strip);
    ctx.drawImage(chartImage, 0, strip);
    ctx.fillStyle = theme.getPropertyValue('--color-ink').trim() || '#e9eef5';
    ctx.font = `${13 * scale}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(title, 8 * scale, strip / 2);
    ctx.textAlign = 'right';
    ctx.fillText(brand, canvas.width - 8 * scale, strip / 2);
    return canvas;
}

export function snapshotFileName(symbol: string, timeframe: string, now: number): string {
    return `${symbol}_${timeframe}_${dayOf(now).replaceAll('-', '')}.png`;
}

/** Ảnh engine (`chart.toDataURL()`) thành canvas có tiêu đề. */
export async function captureChart(url: string, title: string): Promise<HTMLCanvasElement> {
    const image = new Image();
    image.src = url;
    await image.decode();
    return snapshotCanvas(image, title, 'MERIX', window.devicePixelRatio || 1);
}

const toBlob = (canvas: HTMLCanvasElement) =>
    new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob'))), 'image/png'),
    );

export async function downloadCanvas(canvas: HTMLCanvasElement, name: string): Promise<void> {
    const url = URL.createObjectURL(await toBlob(canvas));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    // Huỷ ngay thì vài bản Firefox, Safari huỷ luôn lượt tải: đợi sang lượt kế.
    setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** `false` khi trình duyệt không hỗ trợ hay từ chối chép ảnh. */
export async function copyCanvas(canvas: HTMLCanvasElement): Promise<boolean> {
    try {
        const blob = await toBlob(canvas);
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return true;
    } catch {
        return false;
    }
}

/**
 * Chụp biểu đồ của ô: chép vào clipboard (`copy`, không được thì tải xuống) hay tải xuống. Trả về
 * khoá thông báo cần hiện; ném lỗi khi không tạo được ảnh.
 */
export async function takeImage(
    cell: ChartCell,
    slot: ChartSlot,
    locale: Locale,
    tt: TerminalT,
    copy: boolean,
): Promise<TerminalKey | null> {
    const url = cell.chart.toDataURL();
    // Phiên thật cuối (đang phát lại: phiên ở con trỏ), không phải viên Renko cuối có thể từ nhiều
    // phiên trước.
    const reading = cell.readout(null);
    const last = reading.real ?? reading.bar;
    if (url === null || last === null) return 'toolbar.imageFailed';
    const short = formatTimeframe(slot.timeframe, tt, useTranslations(locale)).short;
    const canvas = await captureChart(
        url,
        `${slot.symbol} · ${short} · ${writeDate(dayOf(last.time), locale)}`,
    );
    if (copy && (await copyCanvas(canvas))) return 'toolbar.imageCopied';
    await downloadCanvas(canvas, snapshotFileName(slot.symbol, slot.timeframe, Date.now()));
    return copy ? 'toolbar.copyFallback' : null;
}
