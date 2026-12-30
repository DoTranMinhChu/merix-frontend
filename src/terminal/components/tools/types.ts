/** Hợp đồng giữa các lối vào của terminal và ba bảng lọc mã, kiểm thử, cảnh báo. Chỉ có kiểu. */
import type { LineGeometry } from '@merix/analysis';
import type { Params } from '../../formula/protocol';
import type { DefId } from '../../indicators/user';

/**
 * Công thức đưa vào bảng. `name` và `params` có thể là getter, đổi theo host hay theo trình soạn: đọc
 * trong JSX hay memo. Từ liên kết `#scan=` thì `name` rỗng và `params` là `{}` tới khi host nạp xong.
 */
export interface ToolTarget {
    readonly defId: DefId;
    readonly params: Params;
    readonly name: string;
}

/**
 * `daily`: đường đang thấy được vẽ trên nến ngày thường. `false` (khung khác, kiểu nến biến đổi) thì
 * mức của nó khác trên nến ngày mà cảnh báo xét: biểu mẫu nói lý do và không cho lưu.
 */
export type AlertDraft =
    | { kind: 'PRICE'; symbol: string; level: number | null }
    | {
          kind: 'DRAWING';
          symbol: string;
          geometry: LineGeometry;
          name: string;
          daily: boolean;
      }
    | {
          kind: 'INDICATOR';
          symbol: string;
          target: ToolTarget;
          plotId: string;
          name: string;
          daily: boolean;
      }
    | { kind: 'FORMULA'; symbol: string; target: ToolTarget };

export type ToolKind = 'scan' | 'tester' | 'alerts';

/** Mở một bảng; không có thứ đưa vào thì bảng giữ thứ đang có. */
export interface OpenTool {
    (kind: 'scan' | 'tester', target?: ToolTarget): void;
    (kind: 'alerts', draft?: AlertDraft): void;
}

/** Thứ mỗi bảng được yêu cầu làm gần nhất. */
export interface ToolAsks {
    readonly scan?: ToolTarget;
    readonly tester?: ToolTarget;
    readonly alerts?: AlertDraft & { n: number };
}
