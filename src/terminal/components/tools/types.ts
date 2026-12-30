/** Hợp đồng giữa các lối vào của terminal và lọc mã, kiểm thử, cảnh báo. Chỉ có kiểu. */
import type { LineGeometry } from '@merix/analysis';
import type { Params } from '../../formula/protocol';
import type { DefId } from '../../indicators/user';

/**
 * Công thức đưa vào bảng. `name` và `params` có thể là getter, đổi theo host: đọc trong JSX hay memo
 * (trừ trong `AlertDraft`). Từ liên kết `#scan=` thì `name` rỗng và `params` là `{}` tới khi host nạp
 * xong. Từ trình soạn thì tất cả là bản chụp lúc bấm, kèm `source`: `custom:preview` ở host luôn là
 * công thức chạy được gần nhất của trình soạn, nên hỏi `editor/handover.ts` trước khi chạy.
 */
export interface ToolTarget {
    readonly defId: DefId;
    readonly params: Params;
    readonly name: string;
    /** Chỉ khi đưa từ trình soạn. */
    readonly source?: string;
}
export type HandedTarget = ToolTarget & { readonly source: string };

/**
 * `daily`: đường đang thấy được vẽ trên nến ngày thường. `false` (khung khác, kiểu nến biến đổi) thì
 * mức của nó khác trên nến ngày mà cảnh báo xét: biểu mẫu nói lý do và không cho lưu.
 *
 * `target` là bản chụp lúc bấm, không phải getter. Của chỉ báo trên biểu đồ thì tên, tham số và `rev` đi
 * với nhau: `rev` là `host.info(defId).rev` lúc ấy, khác `rev` hiện tại thì mã đã đổi, biểu mẫu mời bấm
 * lại nút cảnh báo, không cho lưu. Chỉ báo dựng sẵn không có trong host: `rev` là 0, không cần so.
 *
 * `priceBasis` là mốc giá của nến ở ô được bấm: ô khác cùng mã có thể đã tải giá điều chỉnh mới. Mức để
 * trống thì chưa lấy gì từ ô nào: biểu mẫu dùng mốc của lịch sử giá nó hiện.
 */
export type AlertDraft =
    | { kind: 'PRICE'; symbol: string; priceBasis: string | null; level: number }
    | { kind: 'PRICE'; symbol: string; level: null }
    | {
          kind: 'DRAWING';
          symbol: string;
          priceBasis: string | null;
          geometry: LineGeometry;
          name: string;
          daily: boolean;
      }
    | {
          kind: 'INDICATOR';
          symbol: string;
          priceBasis: string | null;
          target: ToolTarget;
          rev: number;
          plotId: string;
          name: string;
          daily: boolean;
      }
    | { kind: 'FORMULA'; symbol: string; target: HandedTarget };

/** Lọc mã là một trang riêng (`/scan`), không phải bảng của terminal. */
export type ToolKind = 'tester' | 'alerts';

/** Mở một bảng; không có thứ đưa vào thì bảng giữ thứ đang có. */
export interface OpenTool {
    (kind: 'tester', target?: ToolTarget): void;
    (kind: 'alerts', draft?: AlertDraft): void;
}

/** Thứ mỗi bảng được yêu cầu làm gần nhất. */
export interface ToolAsks {
    readonly tester?: ToolTarget;
    readonly alerts?: AlertDraft & { n: number };
}
