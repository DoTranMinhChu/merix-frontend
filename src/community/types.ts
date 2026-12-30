/** Kiểu của "Hợp đồng API" cộng đồng (kế hoạch 5a). JSON camelCase; mọi mã là chuỗi. */
import type { AlertCondition } from '@merix/analysis';
import type { AlertKind, StopReason } from '../tools/types';

export interface Person {
    handle: string;
    displayName: string;
}

export interface AuthorProfile extends Person {
    bio: string;
    followerCount: number;
    /** `null` với khách. */
    viewer: { following: boolean; self: boolean } | null;
}

export interface CommentView {
    commentId: string;
    /** `null` khi không phải `VISIBLE`; `body` cũng vậy. */
    author: Person | null;
    body: string | null;
    state: 'VISIBLE' | 'DELETED' | 'HIDDEN';
    createdAt: string;
    editedAt: string | null;
    mine: boolean;
    byIndicatorAuthor: boolean;
}

export interface ThreadView extends CommentView {
    /** Cũ trước; 20 cái đầu, đủ khi hỏi bằng `thread`. */
    replies: CommentView[];
    replyCount: number;
}

export interface SocialPage {
    indicatorId: string;
    likeCount: number;
    viewer: { liked: boolean; followsAuthor: boolean; isAuthor: boolean } | null;
    pinned: ThreadView | null;
    /** Mới trước, không lặp lại cái đã ghim. */
    comments: ThreadView[];
    nextBefore: string | null;
}

export const RULES = ['SPAM', 'SCAM', 'ABUSE', 'COPIED', 'MISLEADING', 'OTHER'] as const;
export type Rule = (typeof RULES)[number];
export type TargetKind = 'INDICATOR' | 'COMMENT' | 'USER';
export const ACTIONS = ['HIDE', 'RESTORE', 'LOCK', 'UNLOCK', 'DISMISS'] as const;
export type Action = (typeof ACTIONS)[number];

export interface NotificationItem {
    notificationId: string;
    kind: 'COMMENT' | 'REPLY' | 'FOLLOW' | 'NEW_VERSION' | 'MODERATION' | 'SOURCE_READ' | 'ALERT';
    actor: Person | null;
    count: number;
    /** Đủ micro giây: gửi lại nguyên chuỗi làm `upTo`, không qua `Date`. */
    at: string;
    read: boolean;
    /**
     * `slug` là `null` khi trang không còn mở được. Chỉ báo đã gỡ thì chỉ tác giả của nó còn thấy tên;
     * với người khác cả đối tượng là `null`.
     */
    indicator: { slug: string | null; name: string } | null;
    commentId: string | null;
    detail: {
        version?: string;
        reason?: string;
        /** Khoá và mở khoá thì báo bằng thư. */
        action?: 'HIDE' | 'RESTORE';
        rule?: Rule;
        note?: string;
        targetKind?: TargetKind;
        // Từ đây là của `ALERT`. Có `stopReason` là cảnh báo đã dừng, khi đó chỉ còn mã và tên.
        symbol?: string;
        kind?: AlertKind;
        condition?: AlertCondition;
        /**
         * Mức của đúng phiên ấy; như `close`, theo đơn vị của biểu đồ. Với chỉ báo: giá trị của chính
         * nó, không phải mức người dùng đặt.
         */
        level?: number;
        /** Chỉ của chỉ báo: mức người dùng đặt; `null` khi so giá đóng cửa với đường của chỉ báo. */
        alertLevel?: number | null;
        close?: number;
        /** Phiên gần nhất đã xảy ra, YYYY-MM-DD. */
        session?: string;
        /** Tên và lời nhắn do chính chủ cảnh báo gõ. */
        label?: string;
        message?: string;
        stopReason?: Exclude<StopReason, 'EXPIRED'>;
        /** `false`: báo một lần, nay đã thôi theo dõi. Thông báo cũ không có. */
        repeat?: boolean | null;
    };
}

export interface CaseView {
    caseId: string;
    targetKind: TargetKind;
    closedAt: string | null;
    reportCount: number;
    lastReportedAt: string;
    /** `lockedByAdmin`: chỉ quản trị viên mở khoá được. */
    owner: Person & { createdAt: string; locked: boolean; lockedByAdmin: boolean; staff: boolean };
    target: {
        label: string;
        text: string;
        href: string | null;
        hidden: boolean;
        /** Chỉ quản trị viên khôi phục được. */
        hiddenByAdmin: boolean;
        visibility: 'OPEN' | 'PROTECTED' | null;
        version: string | null;
    };
    /** 10 cái mới nhất, như `decisions`. */
    reports: { reporter: Person; rule: Rule; note: string; at: string; snapshot: string | null }[];
    decisions: {
        decisionId: string;
        moderator: Person;
        action: Action;
        rule: Rule | null;
        note: string;
        at: string;
    }[];
    /** 20 người, chỉ khi `INDICATOR`. */
    recentLikers: (Person & { createdAt: string; likedAt: string })[];
    /** Chỉ khi chỉ báo đang ẩn: bản khác của cùng tác giả, cùng công thức, chưa ẩn. */
    copies: { slug: string; name: string }[];
}

export interface CasePage {
    cases: CaseView[];
    nextBefore: string | null;
}

export interface DecisionInput {
    caseId: string;
    action: Action;
    rule: Rule | null;
    note: string;
    /** Quyết định mới nhất mà người kiểm duyệt đã thấy; lệch thì `CASE_CHANGED`. */
    lastDecisionId: string | null;
}
