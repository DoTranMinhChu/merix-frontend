/** Kiểu của "Hợp đồng API" thư viện chỉ báo (kế hoạch 3a). JSON camelCase. */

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
    /** `REMOVED`: `slug` và `name` là chuỗi rỗng. */
    state: 'LISTED' | 'UNLISTED' | 'REMOVED';
}

export interface ImportRef extends VersionRef {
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
    visibility: string;
    author: AuthorRef;
    latestVersionId: number;
    latestVersion: string;
    publishedAt: string;
    useCount: number;
    derivedFrom: VersionRef | null;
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
}

export interface VersionDetail extends VersionSummary {
    source: string;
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

export interface BundleVersion {
    versionId: number;
    slug: string;
    name: string;
    version: string;
    author: AuthorRef;
    visibility: string;
    source: string;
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
