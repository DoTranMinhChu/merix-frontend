/**
 * Kiểu viết tay của bảng giá, trang mã, cộng đồng, thư viện, công thức ẩn, công cụ, tài khoản và
 * nhóm cảnh báo khớp hai chiều với `contracts/openapi.json`: tên trường, loại (mã số hay mã chữ), có thể thiếu hay `null`, giá trị cố
 * định, và mọi mã lỗi hiện ra được đều có câu.
 *
 * `Fields<T>` tính bảng trường từ kiểu, nên bảng sai với kiểu là lỗi biên dịch, bảng sai với hợp đồng
 * là test đỏ. Hợp đồng không phân biệt "thiếu" với `null`: `?` là cả hai.
 *
 * Chưa kiểm được: ruột của `output`, `report`, `trades`, `cells` và `inputs` (hợp đồng chỉ ghi là đối
 * tượng), và `ReportInput` (trang gửi thẳng các ô của biểu mẫu, không có kiểu viết tay).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Axis, LineGeometry } from '@merix/analysis';
import type { Signal } from '@merix/formula';
import { describe, expect, it } from 'vitest';
import { communityError } from '@core/i18n/community-errors';
import { actionLabel, detailLines } from '@modules/admin/ledger';
import type { ListInput } from '../../account/client';
import type { ServerDocMeta, ServerList, SyncSnapshot } from '../../account/plan';
import type * as Community from '../../community/types';
import type * as Library from '../../library/types';
import type { WatchlistSort } from '../../terminal/watchlist/sort';
import { editorEn, editorVi } from '../../terminal/i18n/editor';
import type * as Tools from '../../tools/types';
import type { SignUpInput } from './account';
import type { Account, TokenPair } from './account-types';
import type { OpenGroup } from './admin-types';
import type { M0AbstainReason, M0Forecast, M0Forecasts, M0State } from './m0';
import type { BoardItem, BoardSector, MarketBoard, SessionTone } from './marketBoard';
import type { AuditEntry, AuditPage, HiddenSource, SourceReadInput } from './protected';
import type { SymbolNews, SymbolOverview, SymbolQuote, SymbolSession } from './symbolOverview';

interface Schema {
    type?: string | string[];
    enum?: string[];
    description?: string;
    properties?: Record<string, Schema>;
    required?: string[];
    items?: Schema;
    allOf?: Schema[];
    oneOf?: Schema[];
    $ref?: string;
}
interface Operation {
    responses: Record<string, { description: string }>;
}
const openapi = JSON.parse(
    readFileSync(
        fileURLToPath(new URL('../../../contracts/openapi.json', import.meta.url)),
        'utf8',
    ),
) as { paths: Record<string, Record<string, Operation>>; components: { schemas: object } };
const schemas = openapi.components.schemas as Record<string, Schema>;

type Base<T> = [T] extends [string]
    ? 'string'
    : [T] extends [number]
      ? 'number'
      : [T] extends [boolean]
        ? 'boolean'
        : [T] extends [readonly (infer Item)[]]
          ? `${Field<Item>}[]`
          : [T] extends [object]
            ? 'object'
            : 'any';
type Field<T> = null extends T
    ? `?${Base<NonNullable<T>>}`
    : undefined extends T
      ? `?${Base<NonNullable<T>>}`
      : Base<T>;
type Fields<T> = { [K in keyof T]-?: Field<T[K]> };
type KeysOfEach<T> = T extends T ? keyof T : never;

function schemaOf(name: string): Schema {
    const schema = schemas[name];
    if (!schema) throw new Error(`openapi.json không có schema ${name} (npm run gen:contract)`);
    return schema;
}

/** Thuộc tính của một schema, gộp cả các phần `allOf`. */
function properties(schema: Schema): Record<string, { schema: Schema; required: boolean }> {
    const target = schema.$ref ? schemaOf(schema.$ref.split('/').at(-1)!) : schema;
    const own = Object.entries(target.properties ?? {}).map(([name, each]) => [
        name,
        { schema: each, required: !!target.required?.includes(name) },
    ]);
    return Object.assign({}, ...(target.allOf ?? []).map(properties), Object.fromEntries(own));
}

function kindOf(schema: Schema): string {
    if (schema.$ref) return schemaOf(schema.$ref.split('/').at(-1)!).enum ? 'string' : 'object';
    if (schema.type === 'null') return 'null';
    if (schema.oneOf) {
        const kinds = schema.oneOf.map(kindOf);
        return `${kinds.includes('null') ? '?' : ''}${kinds.find((kind) => kind !== 'null')}`;
    }
    // Không ghi loại nghĩa là gì cũng được, kể cả `null`.
    if (!schema.type) return '?any';
    const types = [schema.type].flat();
    const type = types.find((each) => each !== 'null')!;
    const base =
        type === 'array' ? `${kindOf(schema.items!)}[]` : type === 'integer' ? 'number' : type;
    return types.includes('null') ? `?${base}` : base;
}

const contractFields = (name: string) =>
    Object.fromEntries(
        Object.entries(properties(schemaOf(name))).map(([field, { schema, required }]) => {
            const kind = kindOf(schema);
            return [field, required || kind.startsWith('?') ? kind : `?${kind}`];
        }),
    );

// `satisfies` chỉ bắt trường thừa ở chính chỗ viết bảng, nên bảng dùng chung cũng phải có nó.
const PERSON = {
    handle: 'string',
    displayName: 'string',
} as const satisfies Fields<Community.Person>;
const COMMENT = {
    commentId: 'string',
    author: '?object',
    body: '?string',
    state: 'string',
    createdAt: 'string',
    editedAt: '?string',
    mine: 'boolean',
    byIndicatorAuthor: 'boolean',
} as const satisfies Fields<Community.CommentView>;
const VERSION_REF = {
    versionId: 'number',
    slug: 'string',
    name: 'string',
    version: 'string',
    author: 'object',
    authorLocked: 'boolean',
    state: 'string',
} as const satisfies Fields<Library.VersionRef>;
const VERSION_SUMMARY = {
    versionId: 'number',
    version: 'string',
    notes: 'string',
    publishedAt: 'string',
    visibility: 'string',
    runsOnServer: 'boolean',
    signals: 'string[]',
} as const satisfies Fields<Library.VersionSummary>;
const PUBLISH_VERSION = {
    version: 'string',
    notes: 'string',
    source: 'string',
    derivedFromVersionId: '?number',
    visibility: 'string',
} as const satisfies Fields<Library.PublishVersion>;
const TEST_INPUT = {
    window: 'object',
    params: 'object',
    rules: 'object',
    from: 'string',
    grid: '?object[]',
} as const satisfies Fields<Tools.TestRequest>;
const FIRE = {
    session: 'string',
    close: 'number',
    level: '?number',
    condition: '?string',
    alertLevel: '?number',
} as const satisfies Fields<NonNullable<Tools.AlertView['lastFire']>>;
const LIST_INPUT = {
    name: 'string',
    position: 'number',
    sort: '?object',
    symbols: 'string[]',
} as const satisfies Fields<ListInput>;

const TYPES: Record<string, Record<string, string>> = {
    // Bảng giá và trang mã.
    MarketBoard: {
        tradingDate: '?string',
        foreignDate: '?string',
        forecastOriginSession: '?string',
        forecastSession: '?string',
        staleFrom: '?string',
        refreshedAt: '?string',
        totalAssets: 'number',
        market: 'object',
        sectors: 'object[]',
        items: 'object[]',
        disclaimer: 'string',
    } satisfies Fields<MarketBoard>,
    BoardMarket: {
        valueVnd: '?number',
        foreignNetVnd: '?number',
        advancers: 'number',
        decliners: 'number',
        unchanged: 'number',
    } satisfies Fields<MarketBoard['market']>,
    BoardSector: {
        code: 'string',
        name: 'string',
        changePct: '?number',
        monthPct: '?number',
        valueVnd: 'number',
    } satisfies Fields<BoardSector>,
    BoardItem: {
        symbol: 'string',
        name: 'string',
        exchange: 'string',
        sector: '?string',
        tradingDate: 'string',
        close: 'number',
        reference: 'number',
        ceiling: '?number',
        floor: '?number',
        tone: 'string',
        changePct: 'number',
        weekPct: '?number',
        monthPct: '?number',
        volume: '?number',
        volumeRatio: '?number',
        valueVnd: '?number',
        foreignNetVnd: '?number',
        spark: 'number[]',
        rsi14: '?number',
        sma20GapPct: '?number',
        sma20Cross: '?string',
        atYearHigh: 'boolean',
        atYearLow: 'boolean',
        probabilityUp: '?number',
        forecastState: '?string',
    } satisfies Fields<BoardItem>,
    M0Forecasts: {
        asset: 'object',
        originSession: 'string',
        forecastSession: 'string',
        staleFrom: 'string',
        issuedAt: 'string',
        items: 'object[]',
    } satisfies Fields<M0Forecasts>,
    M0Forecast: {
        target: 'string',
        horizonSessions: 'number',
        targetDate: 'string',
        targetDateProjected: 'boolean',
        shown: 'string',
        up: '?number',
        flat: '?number',
        down: '?number',
        low: '?number',
        high: '?number',
        state: 'string',
        abstainReason: '?string',
        evidence: '?object',
    } satisfies Fields<M0Forecast>,
    M0Evidence: {
        stage0: 'string',
        deltaBrier: '?number',
        ciLow: '?number',
        ciHigh: '?number',
        period: 'string',
    } satisfies Fields<NonNullable<M0Forecast['evidence']>>,
    SymbolOverview: {
        symbol: 'string',
        name: 'string',
        level: 'string',
        exchange: '?string',
        sector: '?string',
        quote: '?object',
        sessions: 'object[]',
        news: 'object[]',
    } satisfies Fields<SymbolOverview>,
    OverviewQuote: {
        tradingDate: 'string',
        close: 'number',
        reference: 'number',
        ceiling: '?number',
        floor: '?number',
        tone: 'string',
        changePct: 'number',
        volume: '?number',
        valueVnd: '?number',
        foreignNetVnd: '?number',
        foreignDate: '?string',
        yearLow: 'number',
        yearHigh: 'number',
    } satisfies Fields<SymbolQuote>,
    OverviewSession: {
        date: 'string',
        close: 'number',
        changePct: '?number',
        tone: 'string',
        volume: '?number',
        valueVnd: '?number',
        foreignNetVnd: '?number',
        propNetVnd: '?number',
    } satisfies Fields<SymbolSession>,
    OverviewNews: {
        title: 'string',
        url: 'string',
        publishedAt: '?string',
        timeKnown: 'boolean',
        source: 'string',
    } satisfies Fields<SymbolNews>,

    // Nhóm cảnh báo của trang quản trị.
    AlertGroup: {
        code: 'string',
        severity: 'string',
        count: 'number',
        newestAt: 'string',
        newestAlertId: 'number',
        alerts: 'object[]',
    } satisfies Fields<OpenGroup>,
    OpenAlert: {
        alertId: 'number',
        severity: 'string',
        message: 'string',
        jobRunId: '?number',
        createdAt: 'string',
    } satisfies Fields<OpenGroup['alerts'][number]>,

    // Cộng đồng.
    Person: PERSON,
    AuthorProfile: {
        ...PERSON,
        bio: 'string',
        followerCount: 'number',
        viewer: '?object',
    } satisfies Fields<Community.AuthorProfile>,
    AuthorViewer: { following: 'boolean', self: 'boolean' } satisfies Fields<
        NonNullable<Community.AuthorProfile['viewer']>
    >,
    CommentView: COMMENT,
    ThreadView: {
        ...COMMENT,
        replies: 'object[]',
        replyCount: 'number',
    } satisfies Fields<Community.ThreadView>,
    SocialPage: {
        indicatorId: 'string',
        likeCount: 'number',
        viewer: '?object',
        pinned: '?object',
        comments: 'object[]',
        nextBefore: '?string',
    } satisfies Fields<Community.SocialPage>,
    SocialViewer: {
        liked: 'boolean',
        followsAuthor: 'boolean',
        isAuthor: 'boolean',
    } satisfies Fields<NonNullable<Community.SocialPage['viewer']>>,
    NotificationItem: {
        notificationId: 'string',
        kind: 'string',
        actor: '?object',
        count: 'number',
        at: 'string',
        read: 'boolean',
        indicator: '?object',
        commentId: '?string',
        detail: 'object',
    } satisfies Fields<Community.NotificationItem>,
    NotificationIndicator: { slug: '?string', name: 'string' } satisfies Fields<
        NonNullable<Community.NotificationItem['indicator']>
    >,
    NotificationDetail: {
        version: '?string',
        reason: '?string',
        action: '?string',
        rule: '?string',
        note: '?string',
        targetKind: '?string',
        symbol: '?string',
        kind: '?string',
        condition: '?string',
        level: '?number',
        alertLevel: '?number',
        close: '?number',
        session: '?string',
        label: '?string',
        message: '?string',
        stopReason: '?string',
        repeat: '?boolean',
    } satisfies Fields<Community.NotificationItem['detail']>,

    // Kiểm duyệt.
    CasePage: { cases: 'object[]', nextBefore: '?string' } satisfies Fields<Community.CasePage>,
    CaseView: {
        caseId: 'string',
        targetKind: 'string',
        closedAt: '?string',
        reportCount: 'number',
        lastReportedAt: 'string',
        owner: 'object',
        target: 'object',
        reports: 'object[]',
        decisions: 'object[]',
        recentLikers: 'object[]',
        copies: 'object[]',
    } satisfies Fields<Community.CaseView>,
    CaseOwner: {
        ...PERSON,
        createdAt: 'string',
        locked: 'boolean',
        lockedByAdmin: 'boolean',
        staff: 'boolean',
    } satisfies Fields<Community.CaseView['owner']>,
    CaseTarget: {
        label: 'string',
        text: 'string',
        href: '?string',
        hidden: 'boolean',
        hiddenByAdmin: 'boolean',
        visibility: '?string',
        version: '?string',
    } satisfies Fields<Community.CaseView['target']>,
    CaseReport: {
        reporter: 'object',
        rule: 'string',
        note: 'string',
        at: 'string',
        snapshot: '?string',
    } satisfies Fields<Community.CaseView['reports'][number]>,
    CaseDecision: {
        decisionId: 'string',
        moderator: 'object',
        action: 'string',
        rule: '?string',
        note: 'string',
        at: 'string',
    } satisfies Fields<Community.CaseView['decisions'][number]>,
    CaseLiker: { ...PERSON, createdAt: 'string', likedAt: 'string' } satisfies Fields<
        Community.CaseView['recentLikers'][number]
    >,
    CaseCopy: { slug: 'string', name: 'string' } satisfies Fields<
        Community.CaseView['copies'][number]
    >,
    DecisionInput: {
        caseId: 'string',
        action: 'string',
        rule: '?string',
        note: 'string',
        lastDecisionId: '?string',
    } satisfies Fields<Community.DecisionInput>,

    // Thư viện.
    AuthorRef: { handle: 'string', displayName: 'string' } satisfies Fields<Library.AuthorRef>,
    VersionRef: VERSION_REF,
    ImportRef: {
        ...VERSION_REF,
        alias: 'string',
        relation: 'string',
    } satisfies Fields<Library.ImportRef>,
    IndicatorCard: {
        indicatorId: 'number',
        slug: 'string',
        name: 'string',
        summary: 'string',
        category: 'string',
        visibility: 'string',
        author: 'object',
        latestVersionId: 'number',
        latestVersion: 'string',
        publishedAt: 'string',
        useCount: 'number',
        likeCount: 'number',
        derivedFrom: '?object',
        signals: 'string[]',
    } satisfies Fields<Library.IndicatorCard>,
    IndicatorPage: {
        items: 'object[]',
        nextCursor: '?string',
    } satisfies Fields<Library.IndicatorPage>,
    VersionSummary: VERSION_SUMMARY,
    VersionDetail: {
        ...VERSION_SUMMARY,
        source: '?string',
        inputs: 'object[]',
        imports: 'object[]',
    } satisfies Fields<Library.VersionDetail>,
    IndicatorDetail: {
        card: 'object',
        description: 'string',
        state: 'string',
        selected: 'object',
        versions: 'object[]',
        lineage: 'object[]',
        importedBy: 'object[]',
        importedByCount: 'number',
        forks: 'object[]',
        forkCount: 'number',
    } satisfies Fields<Library.IndicatorDetail>,
    PublicInput: {
        name: 'string',
        type: 'object',
        // Chữ, số, đúng/sai hay `null`: hợp đồng để trống loại.
        defaultValue: '?any',
        title: '?string',
        min: '?number',
        max: '?number',
        step: '?number',
    } satisfies Fields<Library.PublicInput>,
    InputType: { kind: 'string' } satisfies Fields<Library.PublicInput['type']>,
    BundleImport: { alias: 'string', versionId: 'number' } satisfies Fields<Library.BundleImport>,
    LatestVersion: { versionId: 'number', version: 'string' } satisfies Fields<
        Library.BundleVersion['latest']
    >,
    BundleVersion: {
        versionId: 'number',
        slug: 'string',
        name: 'string',
        version: 'string',
        author: 'object',
        visibility: 'string',
        source: '?string',
        runsOnServer: 'boolean',
        signals: 'string[]',
        overlay: 'boolean',
        inputs: 'object[]',
        imports: 'object[]',
        latest: 'object',
        derivedFrom: '?object',
    } satisfies Fields<Library.BundleVersion>,
    IndicatorBundle: {
        roots: 'object[]',
        versions: 'object[]',
        problems: 'object[]',
    } satisfies Fields<Library.IndicatorBundle>,
    BundleRoot: { ref: 'string', versionId: 'number' } satisfies Fields<
        Library.IndicatorBundle['roots'][number]
    >,
    BundleProblem: { ref: 'string', code: 'string' } satisfies Fields<
        Library.IndicatorBundle['problems'][number]
    >,
    OwnIndicator: {
        card: 'object',
        state: 'string',
        description: 'string',
        derivedFromVersionId: '?number',
        sourceReads: 'object[]',
    } satisfies Fields<Library.OwnIndicator>,
    SourceRead: { version: 'string', reason: 'string', at: 'string' } satisfies Fields<
        Library.OwnIndicator['sourceReads'][number]
    >,
    BarWindow: {
        symbol: 'string',
        timeframe: 'string',
        from: 'string',
        to: 'string',
        priceBasis: '?string',
    } satisfies Fields<Library.BarWindow>,
    RunInput: { window: '?object', params: 'object' } satisfies Fields<Library.RunInput>,
    DraftRunInput: { window: '?object', params: 'object', source: 'string' } satisfies Fields<
        Library.RunInput & { source: string }
    >,
    RunResult: {
        times: 'number[]',
        causal: 'boolean',
        output: 'object',
    } satisfies Fields<Library.RunResult>,
    Published: {
        indicatorId: 'number',
        versionId: 'number',
        slug: 'string',
        version: 'string',
    } satisfies Fields<Library.Published>,
    PublishVersion: PUBLISH_VERSION,
    PublishNew: {
        ...PUBLISH_VERSION,
        slug: 'string',
        name: 'string',
        description: 'string',
        category: 'string',
    } satisfies Fields<Library.PublishNew>,
    IndicatorPatch: {
        name: '?string',
        description: '?string',
        category: '?string',
        listed: '?boolean',
    } satisfies Fields<Library.IndicatorPatchInput>,

    // Công thức ẩn ở trang quản trị.
    SourceReadInput: { versionId: 'number', reason: 'string' } satisfies Fields<SourceReadInput>,
    HiddenSource: {
        slug: 'string',
        version: 'string',
        author: 'string',
        source: 'string',
    } satisfies Fields<HiddenSource>,
    AuditPage: {
        items: 'object[]',
        intact: 'boolean',
        nextBefore: '?number',
    } satisfies Fields<AuditPage>,
    AuditEntry: {
        sequence: 'number',
        at: 'string',
        actor: '?string',
        action: 'string',
        slug: '?string',
        version: '?string',
        versionId: '?number',
        detail: 'object',
    } satisfies Fields<AuditEntry>,

    // Lọc mã và kiểm thử.
    ScanInput: {
        target: 'object',
        params: 'object',
        timeframe: 'string',
        within: 'number',
    } satisfies Fields<Tools.ScanRequest>,
    ScanStatus: {
        scanId: 'string',
        state: 'string',
        ahead: 'number',
        done: 'number',
        total: 'number',
        reason: '?string',
        session: '?string',
        current: 'number',
        columns: 'object[]',
        rows: 'object[]',
        skipped: 'object',
        failed: 'number',
    } satisfies Fields<Tools.ScanStatus>,
    ScanColumn: {
        name: 'string',
        format: 'string',
        decimals: '?number',
        align: 'string',
    } satisfies Fields<Tools.ScanStatus['columns'][number]>,
    ScanRow: {
        symbol: 'string',
        date: 'string',
        close: 'number',
        volume: '?number',
        values: '?number[]',
    } satisfies Fields<Tools.ScanStatus['rows'][number]>,
    ScanSkipped: { quiet: 'number', adjusting: 'number' } satisfies Fields<
        Tools.ScanStatus['skipped']
    >,
    TestRules: {
        capital: 'number',
        size: 'number',
        fee: 'number',
        tax: 'number',
        slippage: 'number',
    } satisfies Fields<Tools.TestRules>,
    TestInput: TEST_INPUT,
    DraftTestInput: { ...TEST_INPUT, source: 'string' } satisfies Fields<
        Tools.TestRequest & { source: string }
    >,
    GridAxis: {
        name: 'string',
        from: 'number',
        to: 'number',
        step: 'number',
    } satisfies Fields<Axis>,

    // Cảnh báo giá.
    AlertAnchor: { time: 'number', price: 'number' } satisfies Fields<
        LineGeometry['anchors'][number]
    >,
    AlertLine: {
        anchors: 'object[]',
        flat: 'boolean',
        log: 'boolean',
    } satisfies Fields<LineGeometry>,
    // Máy chủ cho thiếu `params`, `repeat` và `message`; trình duyệt thì luôn gửi đủ.
    AlertInput: {
        symbol: 'string',
        kind: 'string',
        condition: '?string',
        level: '?number',
        priceBasis: '?string',
        geometry: '?object',
        target: '?object',
        params: '?object',
        plotId: '?string',
        label: 'string',
        repeat: '?boolean',
        expiresOn: '?string',
        message: '?string',
    } satisfies Fields<
        Omit<Tools.AlertInput, 'params' | 'repeat' | 'message'> &
            Partial<Pick<Tools.AlertInput, 'params' | 'repeat' | 'message'>>
    >,
    AlertPatch: {
        state: '?string',
        condition: '?string',
        level: '?number',
        priceBasis: '?string',
        repeat: '?boolean',
        expiresOn: '?string',
        message: '?string',
    } satisfies Fields<Tools.AlertPatch>,
    AlertView: {
        alertId: 'string',
        symbol: 'string',
        kind: 'string',
        condition: '?string',
        level: '?number',
        params: 'object',
        plotId: '?string',
        label: 'string',
        repeat: 'boolean',
        expiresOn: '?string',
        message: 'string',
        state: 'string',
        stopReason: '?string',
        checkedSession: 'string',
        waitingForPrices: 'boolean',
        indicator: '?object',
        lastFire: '?object',
    } satisfies Fields<Tools.AlertView>,
    AlertIndicator: { slug: 'string', version: 'string', name: 'string' } satisfies Fields<
        NonNullable<Tools.AlertView['indicator']>
    >,
    AlertLastFire: FIRE,
    AlertFireItem: { ...FIRE, alertId: 'string' } satisfies Fields<Tools.AlertFire>,

    // Tài khoản và đồng bộ.
    TokenPair: {
        accessToken: 'string',
        refreshToken: 'string',
        expiresIn: 'number',
    } satisfies Fields<TokenPair>,
    Account: {
        ...PERSON,
        id: 'number',
        email: 'string',
        bio: 'string',
        role: 'string',
        createdAt: 'string',
    } satisfies Fields<Account>,
    SignupInput: {
        handle: 'string',
        displayName: 'string',
        email: 'string',
        password: 'string',
        locale: 'string',
    } satisfies Fields<SignUpInput>,
    SyncSnapshot: { watchlists: 'object[]', documents: 'object[]' } satisfies Fields<SyncSnapshot>,
    WatchlistDto: {
        ...LIST_INPUT,
        id: 'string',
        version: 'number',
        updatedAt: 'string',
    } satisfies Fields<ServerList>,
    WatchlistSort: { column: 'string', dir: 'string' } satisfies Fields<WatchlistSort>,
    PutWatchlistInput: { ...LIST_INPUT, version: 'number' } satisfies Fields<
        ListInput & { version: number }
    >,
    DocumentMeta: {
        kind: 'string',
        key: 'string',
        version: 'number',
        updatedAt: 'string',
    } satisfies Fields<ServerDocMeta>,
};

describe('kiểu viết tay khớp hai chiều với hợp đồng', () => {
    it.each(Object.entries(TYPES))('%s', (name, fields) => {
        expect(fields).toEqual(contractFields(name));
    });

    // Ở đây kiểu là hợp của các dạng, còn hợp đồng ghi chung một đối tượng: chỉ so được tên.
    it.each(
        Object.entries({
            FormulaTarget: { versionId: 1, source: 1 } satisfies Record<
                KeysOfEach<Tools.FormulaTarget>,
                1
            >,
            TestResult: { kind: 1, report: 1, trades: 1, split: 1, cells: 1 } satisfies Record<
                KeysOfEach<Tools.TestReply>,
                1
            >,
        }),
    )('%s', (name, fields) => {
        expect(Object.keys(fields).sort()).toEqual(Object.keys(contractFields(name)).sort());
    });
});

/** Hợp đồng ghi các giá trị cố định trong mô tả của trường: `` `A`, `B` or `C`, of … ``. */
function documented(name: string, field: string): string[] {
    const text = properties(schemaOf(name))[field]!.schema.description ?? '';
    const values = [...text.split(', of ')[0]!.matchAll(/`(\w+)`/g)].map((found) => found[1]!);
    if (!values.length) throw new Error(`${name}.${field}: hợp đồng không nêu giá trị nào`);
    return [...new Set(values)].sort();
}

const VISIBILITY = { OPEN: 1, PROTECTED: 1 } satisfies Record<Library.Visibility, 1>;
const SIGNALS = { FILTER: 1, COLUMN: 1, BUY: 1, SELL: 1 } satisfies Record<Signal, 1>;
const CATEGORY = {
    TREND: 1,
    MOMENTUM: 1,
    VOLATILITY: 1,
    VOLUME: 1,
    OTHER: 1,
} satisfies Record<Library.Category, 1>;
const ALERT_KIND = { PRICE: 1, DRAWING: 1, INDICATOR: 1, FORMULA: 1 } satisfies Record<
    Tools.AlertKind,
    1
>;
type Detail = Required<Community.NotificationItem['detail']>;

describe('giá trị cố định khớp hợp đồng', () => {
    it.each([
        [
            'SessionTone',
            { UP: 1, DOWN: 1, FLAT: 1, CEILING: 1, FLOOR: 1 } satisfies Record<SessionTone, 1>,
        ],
        [
            'M0State',
            { ABSTAIN: 1, NOT_VALIDATED: 1, NO_SIGNAL: 1, SIGNAL: 1 } satisfies Record<M0State, 1>,
        ],
        [
            'M0AbstainReason',
            {
                PENDING_CORPORATE_ACTION: 1,
                NO_PRICE_AT_ORIGIN: 1,
                NOT_TRADED_AT_ORIGIN: 1,
                INSUFFICIENT_HISTORY: 1,
                RESUMED_AFTER_SUSPENSION: 1,
                MISSING_INPUT: 1,
            } satisfies Record<M0AbstainReason, 1>,
        ],
        ['M0Shown', { M0: 1, B2: 1 } satisfies Record<M0Forecast['shown'], 1>],
        ['M0Target', { T1: 1, T2: 1 } satisfies Record<M0Forecast['target'], 1>],
        ['MeanCross', { UP: 1, DOWN: 1 } satisfies Record<NonNullable<BoardItem['sma20Cross']>, 1>],
    ])('%s', (name, known) => {
        expect(Object.keys(known).sort()).toEqual([...schemaOf(name).enum!].sort());
    });

    const values: [string, string, Record<string, 1>][] = [
        [
            'CommentView',
            'state',
            { VISIBLE: 1, DELETED: 1, HIDDEN: 1 } satisfies Record<
                Community.CommentView['state'],
                1
            >,
        ],
        [
            'NotificationItem',
            'kind',
            {
                COMMENT: 1,
                REPLY: 1,
                FOLLOW: 1,
                NEW_VERSION: 1,
                MODERATION: 1,
                SOURCE_READ: 1,
                ALERT: 1,
            } satisfies Record<Community.NotificationItem['kind'], 1>,
        ],
        [
            'NotificationDetail',
            'action',
            { HIDE: 1, RESTORE: 1 } satisfies Record<Detail['action'], 1>,
        ],
        [
            'CaseDecision',
            'action',
            { HIDE: 1, RESTORE: 1, LOCK: 1, UNLOCK: 1, DISMISS: 1 } satisfies Record<
                Community.Action,
                1
            >,
        ],
        [
            'NotificationDetail',
            'rule',
            {
                SPAM: 1,
                SCAM: 1,
                ABUSE: 1,
                COPIED: 1,
                MISLEADING: 1,
                OTHER: 1,
            } satisfies Record<Community.Rule, 1>,
        ],
        [
            'NotificationDetail',
            'targetKind',
            { INDICATOR: 1, COMMENT: 1, USER: 1 } satisfies Record<Community.TargetKind, 1>,
        ],
        ['NotificationDetail', 'kind', ALERT_KIND],
        [
            'NotificationDetail',
            'condition',
            { CROSS: 1, CROSS_UP: 1, CROSS_DOWN: 1, ABOVE: 1, BELOW: 1 } satisfies Record<
                Detail['condition'],
                1
            >,
        ],
        [
            'NotificationDetail',
            'stopReason',
            { REMOVED: 1, FAILED: 1, DELISTED: 1 } satisfies Record<Detail['stopReason'], 1>,
        ],
        ['AlertView', 'kind', ALERT_KIND],
        [
            'AlertView',
            'state',
            { ACTIVE: 1, FIRED: 1, PAUSED: 1, STOPPED: 1 } satisfies Record<
                Tools.AlertView['state'],
                1
            >,
        ],
        [
            'AlertView',
            'stopReason',
            // `STOPPED`: câu mô tả nhắc tới trạng thái ấy, không phải một lý do.
            { REMOVED: 1, FAILED: 1, DELISTED: 1, EXPIRED: 1, STOPPED: 1 } satisfies Record<
                Tools.StopReason | 'STOPPED',
                1
            >,
        ],
        [
            'VersionRef',
            'state',
            { LISTED: 1, UNLISTED: 1, REMOVED: 1 } satisfies Record<Library.VersionRef['state'], 1>,
        ],
        [
            'ImportRef',
            'relation',
            { IMPORT: 1, EXTEND: 1 } satisfies Record<Library.ImportRef['relation'], 1>,
        ],
        ['IndicatorCard', 'visibility', VISIBILITY],
        ['VersionSummary', 'visibility', VISIBILITY],
        ['BundleVersion', 'visibility', VISIBILITY],
        ['PublishNew', 'visibility', VISIBILITY],
        ['VersionSummary', 'signals', SIGNALS],
        ['BundleVersion', 'signals', SIGNALS],
        ['IndicatorCard', 'category', CATEGORY],
        ['PublishNew', 'category', CATEGORY],
        [
            'ScanInput',
            'timeframe',
            { '1D': 1, '1W': 1, '1M': 1 } satisfies Record<Tools.ScanRequest['timeframe'], 1>,
        ],
        [
            'ScanStatus',
            'state',
            { QUEUED: 1, RUNNING: 1, DONE: 1, FAILED: 1 } satisfies Record<
                Tools.ScanStatus['state'],
                1
            >,
        ],
        [
            'ScanStatus',
            'reason',
            {
                HEAVY: 1,
                CRASHED: 1,
                FAILED: 1,
                UNAVAILABLE: 1,
                TOO_MANY_COLUMNS: 1,
            } satisfies Record<Tools.ScanFailure, 1>,
        ],
        [
            'ScanColumn',
            'align',
            { left: 1, right: 1 } satisfies Record<Tools.ScanStatus['columns'][number]['align'], 1>,
        ],
        ['TestResult', 'kind', { test: 1, sweep: 1 } satisfies Record<Tools.TestReply['kind'], 1>],
        [
            'Account',
            'role',
            { user: 1, moderator: 1, admin: 1 } satisfies Record<Account['role'], 1>,
        ],
        ['WatchlistSort', 'dir', { asc: 1, desc: 1 } satisfies Record<WatchlistSort['dir'], 1>],
    ];
    it.each(values)('%s.%s', (name, field, known) => {
        expect(Object.keys(known).sort()).toEqual(documented(name, field));
    });
});

describe('sổ ghi của công thức ẩn', () => {
    it.each(['vi', 'en'] as const)('mọi việc và mọi trường đều có tên (%s)', (locale) => {
        for (const action of documented('AuditEntry', 'action'))
            expect(actionLabel(locale, action), action).not.toBe(action);
        // `detail` không có trong hợp đồng: các trường mà `NewEntry` của backend ghi.
        for (const field of [
            'visibility',
            'state',
            'reason',
            'runs',
            'newParams',
            'refused',
            'scans',
            'tests',
            'newParamsInAMinute',
            'action',
            'targetKind',
            'targetId',
            'rule',
            'note',
            'caseId',
            'decisionId',
            'account',
            'accountId',
            'from',
            'to',
            'domain',
            'actorRole',
        ]) {
            const [line] = detailLines(locale, { detail: { [field]: 3 } } as unknown as AuditEntry);
            expect(line, field).toMatch(/: 3$/);
            expect(line).not.toBe(`${field}: 3`);
        }
    });
});

/** Các mã lỗi mà mô tả câu trả lời của những đường này nêu tên. */
function errorCodes(path: RegExp, method = /./): string[] {
    const codes = Object.entries(openapi.paths)
        .filter(([route]) => path.test(route))
        .flatMap(([, operations]) => Object.entries(operations))
        .filter(([name]) => method.test(name))
        .flatMap(([, { responses }]) => Object.entries(responses))
        .filter(([status]) => status >= '400')
        .flatMap(([, { description }]) => description.match(/(?<=`)[A-Z][A-Z0-9_]+(?=`)/g) ?? []);
    if (!codes.length) throw new Error(`${path}: hợp đồng không nêu mã lỗi nào`);
    return [...new Set(codes)];
}

describe('mọi mã lỗi hiện ra được đều có câu', () => {
    it.each([
        ['cộng đồng', /^\/api\/v1\/(me\/community|authors|indicator-social)\//],
        ['tài khoản', /^\/api\/v1\/(auth\/.+|me|me\/password)$/],
    ])('%s', (_name, path) => {
        for (const locale of ['vi', 'en'] as const) {
            const unknown = communityError(locale, 'NO_SUCH_CODE');
            const silent = errorCodes(path).filter(
                (code) => communityError(locale, code) === unknown,
            );
            expect(silent, locale).toEqual([]);
        }
    });

    it('đăng chỉ báo', () => {
        for (const catalog of [editorVi, editorEn])
            expect(
                errorCodes(/^\/api\/v1\/me\/indicators(\/\{id\}\/versions)?$/, /^post$/).filter(
                    (code) => !Object.hasOwn(catalog, `publish.error.${code}`),
                ),
            ).toEqual([]);
    });
});
