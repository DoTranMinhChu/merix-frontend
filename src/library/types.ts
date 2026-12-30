/** Kiểu của "Hợp đồng API" thư viện chỉ báo (kế hoạch 3a và 4a). JSON camelCase. */
import type { Signal } from '@merix/formula';
import type { SafeOutput } from '../terminal/formula/protocol';

/** Mức của từng phiên bản: một chỉ báo có thể có cả bản mở lẫn bản ẩn. */
export type Visibility = 'OPEN' | 'PROTECTED';

export interface AuthorRef {
    handle: string;
    displayName: string;
}

export interface VersionRef {
    versionId: number;
    slug: string;
    name: string;
    version: string;
    author: AuthorRef;
    /** Trang của chỉ báo và của tác giả không mở được nữa; các phiên bản vẫn chạy. */
    authorLocked: boolean;
    /** `REMOVED`: `slug` và `name` là chuỗi rỗng. */
    state: 'LISTED' | 'UNLISTED' | 'REMOVED';
}

export interface ImportRef extends VersionRef {
    /** Rỗng khi công thức gọi nó là công thức ẩn. */
    alias: string;
    relation: 'IMPORT' | 'EXTEND';
}

export interface IndicatorCard {
    indicatorId: number;
    slug: string;
    name: string;
    /** 160 ký tự đầu của mô tả. */
    summary: string;
    category: string;
    /** Mức của bản mới nhất. */
    visibility: Visibility;
    author: AuthorRef;
    latestVersionId: number;
    latestVersion: string;
    publishedAt: string;
    useCount: number;
    likeCount: number;
    derivedFrom: VersionRef | null;
    /** Của bản mới nhất; rỗng khi bản ấy đăng từ trước khi có mục này. */
    signals: Signal[];
}

export interface IndicatorPage {
    items: IndicatorCard[];
    nextCursor: string | null;
}

export interface VersionSummary {
    versionId: number;
    version: string;
    notes: string;
    publishedAt: string;
    visibility: Visibility;
    /** Bản ẩn, hoặc bản gọi một bản ẩn (trực tiếp hay qua nhiều lớp). */
    runsOnServer: boolean;
    signals: Signal[];
}

export interface VersionDetail extends VersionSummary {
    /** `null` khi `PROTECTED`. */
    source: string | null;
    inputs: object[];
    imports: ImportRef[];
}

export interface IndicatorDetail {
    card: IndicatorCard;
    description: string;
    state: string;
    selected: VersionDetail;
    /** Mới trước, ≤ 100. */
    versions: VersionSummary[];
    /** Gần trước, ≤ 10. */
    lineage: VersionRef[];
    importedBy: VersionRef[];
    importedByCount: number;
    forks: VersionRef[];
    forkCount: number;
}

export interface BundleImport {
    alias: string;
    versionId: number;
}

/** Tham số mà ai cũng thấy; không có vị trí trong mã nguồn. */
export interface PublicInput {
    name: string;
    type: { kind: string };
    defaultValue: number | string | boolean | null;
    title?: string;
    min?: number;
    max?: number;
    step?: number;
}

export interface BundleVersion {
    versionId: number;
    slug: string;
    name: string;
    version: string;
    author: AuthorRef;
    visibility: Visibility;
    /** `null` khi `PROTECTED`. */
    source: string | null;
    runsOnServer: boolean;
    signals: Signal[];
    overlay: boolean;
    inputs: PublicInput[];
    imports: BundleImport[];
    latest: { versionId: number; version: string };
    derivedFrom: VersionRef | null;
}

export interface IndicatorBundle {
    /** `ref`: chuỗi đã hỏi, `slug@x.y.z` hay `<versionId>`. */
    roots: { ref: string; versionId: number }[];
    versions: BundleVersion[];
    /** `code`: `INDICATOR_NOT_FOUND` | `INDICATOR_REMOVED`. */
    problems: { ref: string; code: string }[];
}

export interface OwnIndicator {
    card: IndicatorCard;
    state: string;
    description: string;
    derivedFromVersionId: number | null;
    /** Các lần quản trị đọc mã ẩn, mới trước, ≤ 20. */
    sourceReads: { version: string; reason: string; at: string }[];
}

/** Khoảng nến biểu đồ đang có. Máy chủ tự đọc nến; không bao giờ gửi nến lên. */
export interface BarWindow {
    symbol: string;
    /** `1D`, `3D`, `2W`, `6M`… */
    timeframe: string;
    /** Phiên đầu và phiên cuối. */
    from: string;
    to: string;
    priceBasis: string | null;
}

export interface RunInput {
    /** `null`: chỉ xin cấu trúc. */
    window: BarWindow | null;
    params: Record<string, number | boolean | string>;
}

export interface RunResult {
    times: number[];
    /** `false`: có nhìn nến cuối, nên không dùng được khi phát lại. */
    causal: boolean;
    output: SafeOutput;
}

export interface Published {
    indicatorId: number;
    versionId: number;
    slug: string;
    version: string;
}

export interface PublishVersion {
    version: string;
    notes: string;
    source: string;
    derivedFromVersionId: number | null;
    visibility: Visibility;
}

export interface PublishNew extends PublishVersion {
    slug: string;
    name: string;
    description: string;
    category: string;
}

export interface IndicatorPatchInput {
    name?: string;
    description?: string;
    category?: string;
    listed?: boolean;
}

export const CATEGORIES = ['TREND', 'MOMENTUM', 'VOLATILITY', 'VOLUME', 'OTHER'] as const;
export type Category = (typeof CATEGORIES)[number];
