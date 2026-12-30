// Hợp đồng giữa giao diện, worker chạy công thức của người dùng, và lõi biểu đồ. Chỉ có kiểu và
// hằng, không import gì lúc chạy: trang mã và worker đều kéo file này vào mà không nặng thêm.
import type { Bar } from '@merix/chart';
import type { Diagnostic, FormulaOutput, InputDeclaration, ParameterValue } from '@merix/formula';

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
    /** Lần chạy mới hơn cùng `slot` đã thay lần này: bỏ qua, không phải lỗi. */
    | 'superseded';

export interface Failure {
    readonly ok: false;
    readonly reason: FailureReason;
    readonly diagnostics: readonly Diagnostic[];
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
}

export interface Ran {
    readonly ok: true;
    readonly output: SafeOutput;
    readonly elapsedMs: number;
}

export type Params = Readonly<Record<string, ParameterValue>>;

export type UserInfo = { readonly rev: number; readonly name: string | null } & (
    | { readonly state: 'loading' }
    | { readonly state: 'failed'; readonly reason: FailureReason }
    | {
          readonly state: 'ready';
          readonly overlay: boolean;
          readonly inputs: readonly InputDeclaration[];
          readonly sample: SafeOutput;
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
     */
    run(
        defId: UserDefId,
        params: Params,
        bars: readonly Bar[],
        slot?: string,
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

export interface Workbench extends UserHost {
    /** Chạy ở worker của trình soạn; bản mới bỏ bản cũ. */
    check(source: string): Promise<Checked | Failure>;
    /** Nạp import, gắn vào `PREVIEW_ID` rồi phát `onChange`. */
    setPreview(source: string): Promise<Described | Failure>;
    debugStart(source: string, params: Params, bars: readonly Bar[]): Promise<DebugStep | Failure>;
    debugStep(to: 'next' | 'end', barIndex: number): Promise<DebugStep | Failure>;
    debugStop(): void;
}
