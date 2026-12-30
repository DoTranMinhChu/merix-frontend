// Hợp đồng giữa giao diện, worker chạy công thức của người dùng, và lõi biểu đồ. Chỉ có kiểu và
// hằng, không import gì lúc chạy: trang mã và worker đều kéo file này vào mà không nặng thêm.
import type { Report, Rules, TestBar, Trade } from '@merix/analysis';
import type { Bar } from '@merix/chart';
import type {
    Diagnostic,
    FormulaOutput,
    InputDeclaration,
    ParameterValue,
    Signal,
} from '@merix/formula';
import type { DailyTimeframe } from '@merix/market';
import type { FormulaTarget } from '../../tools/types';
import type { DefId } from '../indicators/user';

/** `custom:` là nháp trên máy, `lib:` là một phiên bản đã đăng. */
export type UserDefId = `custom:${string}` | `lib:${number}`;

/** Công thức đang gõ trong trình soạn, chưa lưu. */
export const PREVIEW_ID = 'custom:preview';

/** Tính theo byte UTF-8, không theo ký tự. */
export const MAX_SOURCE_BYTES = 65_536;

export interface BoundImport {
    readonly alias: string;
    readonly versionId: number;
}

export interface ProgramBundle {
    /** Đổi khi nội dung đổi; khoá cache trong worker. */
    readonly key: string;
    readonly source: string;
    readonly imports: readonly BoundImport[];
    /** Cả bao đóng import; mỗi phiên bản mang bí danh của riêng nó. */
    readonly library: readonly {
        readonly versionId: number;
        readonly source: string;
        readonly imports: readonly BoundImport[];
    }[];
}

export type FailureReason =
    | 'missing'
    | 'removed'
    | 'compile'
    | 'timeout'
    | 'budget'
    | 'offline'
    | 'unsupported'
    | 'crashed'
    // Từ đây là của công thức phải nhờ máy chủ tính (`remote.ts`).
    | 'busy'
    | 'limited'
    | 'paramsLimit'
    | 'signIn'
    /** Trình duyệt đã sang tài khoản khác ở thẻ khác: phải tải lại trang. */
    | 'accountChanged'
    /** Kiểu nến biến đổi: máy chủ chỉ có nến thật. */
    | 'chartType'
    /** Công thức nhìn nến cuối, nên lúc phát lại hay kiểm thử sẽ lộ tương lai. */
    | 'replay'
    /** Nến của máy chủ khác nến đang vẽ: phải tải lại nến. */
    | 'barsChanged'
    /** Gọi chỉ báo ẩn sai cách. */
    | 'argument'
    /** Lần chạy mới hơn cùng `slot` đã thay lần này: bỏ qua, không phải lỗi. */
    | 'superseded';

export interface Failure {
    readonly ok: false;
    readonly reason: FailureReason;
    readonly diagnostics: readonly Diagnostic[];
    /** Chỉ có khi `reason` là `argument`: gọi chỉ báo ẩn sai cách nào. */
    readonly code?: 'PROTECTED_ARGUMENT' | 'PROTECTED_CALLS' | 'EXTEND_PROTECTED';
    /** Công thức phải do máy chủ tính, vì có gọi một bản ẩn. */
    readonly server?: boolean;
    /** Import không lấy được, từ bundle. */
    readonly problems?: readonly { readonly ref: string; readonly code: string }[];
}

export interface ImportRequest {
    readonly alias: string;
    readonly slug: string;
    readonly version: string | null;
    readonly start: number;
    readonly end: number;
}

/** Luôn trả, kể cả khi công thức có lỗi: `valid` mới nói nó chạy được hay không. */
export interface Checked {
    readonly ok: true;
    readonly title: string | null;
    readonly overlay: boolean;
    readonly inputs: readonly InputDeclaration[];
    readonly functions: readonly {
        readonly name: string;
        readonly parameters: readonly string[];
    }[];
    readonly imports: readonly ImportRequest[];
    readonly usesForeign: boolean;
    readonly diagnostics: readonly Diagnostic[];
    readonly valid: boolean;
}

/** Đầu ra đã lọc theo giới hạn của hộp cát. */
export interface SafeOutput extends FormulaOutput {
    /** Có phần bị cắt vì quá số lượng. */
    readonly truncated: boolean;
}

export interface Described extends Checked {
    /** Đầu ra khi chạy trên một nến giả: đủ để biết có những đường nào. */
    readonly sample: SafeOutput;
    /** Công thức khai báo những gì cho lọc mã và kiểm thử: `signalsOf` của `@merix/formula`. */
    readonly signals: readonly Signal[];
    /** Có cộng dồn từ nến đầu (`hasRunningTotal`); vắng khi máy chủ chạy, vì ở đây không có mã. */
    readonly runningTotal?: boolean;
}

export interface Ran {
    readonly ok: true;
    readonly output: SafeOutput;
    readonly elapsedMs: number;
}

export type Params = Readonly<Record<string, ParameterValue>>;

/** Nến đang vẽ là khoảng nào của mã nào, để máy chủ tự đọc đúng các nến đó. */
export interface BarsRef {
    readonly symbol: string;
    readonly timeframe: string;
    /** Phiên ngày cuối đã tải (YYYY-MM-DD), kể cả khi đang phát lại. */
    readonly lastSession: string;
    readonly priceBasis: string | null;
    /** Nến thường, không phải kiểu biến đổi. */
    readonly plain: boolean;
}

export type UserInfo = { readonly rev: number; readonly name: string | null } & (
    | { readonly state: 'loading' }
    | { readonly state: 'failed'; readonly reason: FailureReason }
    | {
          readonly state: 'ready';
          readonly overlay: boolean;
          readonly inputs: readonly InputDeclaration[];
          readonly sample: SafeOutput;
          readonly signals: readonly Signal[];
          readonly runningTotal?: boolean;
          readonly origin: {
              readonly slug: string;
              readonly version: string;
              readonly author: string;
          } | null;
          /** Bản gốc khi đây là bản sửa; bản gốc đã bị gỡ hẳn thì coi như không có. */
          readonly basedOn?: {
              readonly name: string;
              readonly version: string;
              readonly author: string;
          } | null;
          readonly newer: { readonly versionId: number; readonly version: string } | null;
          /** Máy chủ tính, vì là bản ẩn hay có gọi một bản ẩn. */
          readonly server: boolean;
          /** Chính nó là bản ẩn công thức. */
          readonly hidden: boolean;
      }
);

export interface UserHost {
    /** Đồng bộ; lần đầu thấy một id thì bắt đầu nạp nó. */
    info(defId: UserDefId): UserInfo;
    /**
     * `slot`: một chuỗi cho mỗi chỉ báo đang nằm trên biểu đồ. Lần gọi mới thay lần đang chờ cùng
     * `slot`, và lần bị thay trả `superseded` ngay; lần đang chạy vẫn chạy xong.
     *
     * Chuỗi phải khác nhau giữa mọi ô biểu đồ dùng chung host này, không chỉ trong một ô: hai ô trùng
     * chuỗi sẽ thay việc của nhau, và ô thua chỉ thấy `superseded` nên không vẽ gì mà cũng không báo.
     *
     * `ref`: `bars` là nến nào. Thiếu thì công thức do máy chủ tính trả `unsupported`, còn ở đây
     * `interval()` phải đoán từ nến.
     */
    run(
        defId: UserDefId,
        params: Params,
        bars: readonly Bar[],
        slot?: string,
        ref?: BarsRef | null,
    ): Promise<Ran | Failure>;
    retry(defId: UserDefId): void;
    /** Trả hàm huỷ đăng ký. */
    onChange(cb: (defId: UserDefId) => void): () => void;
    dispose(): void;
}

export interface DebugStep {
    readonly line: number | null;
    readonly names: readonly string[];
    readonly done: boolean;
    readonly values: readonly { readonly name: string; readonly value: number | null }[];
}

/** Một lần chạy công thức rồi mua bán thử trên từng khoảng. */
export interface TestJob {
    readonly params: Params;
    /** `key` đổi khi nến đổi: cả lượt dò tham số chỉ gửi nến cho worker một lần. */
    readonly bars: { readonly key: string; readonly rows: readonly TestBar[] };
    readonly rules: Rules;
    readonly timeframe: DailyTimeframe;
    /** Nến đầu và nến cuối của mỗi khoảng; khoảng nào cũng bắt đầu lại từ vốn ban đầu. */
    readonly ranges: readonly (readonly [number, number])[];
    /** `false`: `trades` của mỗi khoảng là mảng rỗng. */
    readonly trades: boolean;
}

export interface TestPart {
    readonly report: Report;
    readonly trades: readonly Trade[];
}

export interface Workbench extends UserHost {
    /** Chạy ở worker của trình soạn; bản mới bỏ bản cũ. */
    check(source: string): Promise<Checked | Failure>;
    /** Nạp import, gắn vào `PREVIEW_ID` rồi phát `onChange`. */
    setPreview(source: string): Promise<Described | Failure>;
    /** `timeframe`: khung của `bars`. */
    debugStart(
        source: string,
        params: Params,
        bars: readonly Bar[],
        timeframe: string,
    ): Promise<DebugStep | Failure>;
    debugStep(to: 'next' | 'end', barIndex: number): Promise<DebugStep | Failure>;
    debugStop(): void;
    /**
     * Thứ gửi cho máy chủ để lọc mã, kiểm thử hay đặt cảnh báo; chờ nạp xong nếu đang nạp. Chỉ báo
     * dựng sẵn là mã nguồn của nó.
     *
     * `hidden`: có phần ẩn, dù ở chính nó hay ở thứ nó gọi, nên phải đăng nhập và máy chủ phải tính.
     */
    serverTarget(
        defId: DefId,
    ): Promise<{ readonly target: FormulaTarget; readonly hidden: boolean } | Failure>;
    /**
     * Mỗi khoảng của `job.ranges` một phần tử. Dãy tín hiệu không ra khỏi worker. Có phần ẩn thì trả
     * `unsupported`, đọc nến cuối thì trả `replay`.
     */
    testRun(defId: UserDefId, job: TestJob): Promise<readonly TestPart[] | Failure>;
}
