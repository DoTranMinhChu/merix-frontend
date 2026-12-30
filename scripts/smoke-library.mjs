// Phần thư viện chỉ báo của backend giả (`smoke-ssr.mjs`): có dữ liệu (một chỉ báo mô tả dài,
// mã dài, tổ tiên đã bị gỡ; một chỉ báo ẩn công thức), không tìm thấy, đã bị gỡ và backend lỗi.
const author = { handle: 'anh_nguyen', displayName: 'Nguyễn Ánh' };
const ref = (slug, name, more) => ({
    versionId: 3,
    slug,
    name,
    version: '1.0.0',
    author,
    state: 'LISTED',
    ...more,
});
const removed = ref('', '', { state: 'REMOVED' });

const card = {
    indicatorId: 1,
    slug: 'rsi_plus',
    name: 'RSI hai đường có vùng quá mua, quá bán tự đổi theo biến động',
    summary:
        'RSI kèm đường trung bình của chính nó; vùng quá mua và quá bán nới ra khi thị trường biến động mạnh.',
    category: 'MOMENTUM',
    visibility: 'OPEN',
    author,
    latestVersionId: 11,
    latestVersion: '1.2.0',
    publishedAt: '2026-12-20T02:00:00Z',
    useCount: 1284,
    derivedFrom: ref('rsi_goc', 'RSI gốc'),
};

const detail = {
    card,
    description: [
        'RSI tính trên giá đóng cửa đã điều chỉnh.',
        'Khi RSI cắt lên đường trung bình ở vùng quá bán, chỉ báo đánh một dấu dưới nến.',
        `Chuỗi không dấu cách: ${'x'.repeat(160)}`,
        ...Array(12).fill('Một đoạn mô tả dài để xem chữ xuống dòng trong khung hẹp ra sao.'),
    ].join('\n'),
    state: 'LISTED',
    selected: {
        versionId: 11,
        version: '1.2.0',
        notes: 'Thêm vùng tô theo biến động.',
        publishedAt: '2026-12-20T02:00:00Z',
        visibility: 'OPEN',
        runsOnServer: false,
        source: [
            'indicator("RSI plus", overlay = false)',
            'length = input.int(14, title = "Độ dài", min = 2, max = 200)',
            `// ${'một dòng chú thích rất dài '.repeat(8)}`,
            ...Array(80).fill('plot(rsi(close, length), title = "RSI", color = "#3d8bfd")'),
        ].join('\n'),
        inputs: [
            {
                name: 'length',
                type: { kind: 'int' },
                defaultValue: 14,
                title: 'Độ dài RSI',
                min: 2,
                max: 200,
            },
            { name: 'source', type: { kind: 'series' }, defaultValue: 'close' },
        ],
        imports: [
            { ...ref('duong_tb', 'Đường trung bình nhanh'), alias: 'tb', relation: 'IMPORT' },
        ],
    },
    versions: ['1.2.0', '1.1.0', '1.0.0'].map((version, i) => ({
        versionId: 11 - i,
        version,
        notes: i === 0 ? 'Thêm vùng tô theo biến động.' : '',
        publishedAt: `2026-12-${20 - i}T02:00:00Z`,
        visibility: 'OPEN',
        runsOnServer: false,
    })),
    lineage: [ref('rsi_goc', 'RSI gốc'), removed],
    importedBy: [ref('bo_loc_rsi', 'Bộ lọc RSI')],
    importedByCount: 27,
    forks: [],
    forkCount: 0,
};

// Bản mới nhất ẩn công thức, các bản cũ vẫn mở. Tên dài nhất cho phép (40 ký tự).
const hiddenCard = {
    ...card,
    indicatorId: 4,
    slug: 'dong_tien_lon_theo_phien_va_khoi_luong_a',
    name: 'Dòng tiền lớn',
    visibility: 'PROTECTED',
    derivedFrom: null,
};
const hidden = {
    ...detail,
    card: hiddenCard,
    selected: { ...detail.selected, visibility: 'PROTECTED', runsOnServer: true, source: null },
    versions: detail.versions.map((v, i) =>
        i === 0 ? { ...v, visibility: 'PROTECTED', runsOnServer: true } : v,
    ),
};

const items = [
    card,
    hiddenCard,
    {
        ...card,
        indicatorId: 2,
        slug: 'ema_cat',
        name: 'EMA cắt nhau',
        summary: 'Hai đường EMA và dấu ở điểm cắt.',
        category: 'TREND',
        useCount: 1,
        derivedFrom: removed,
    },
    {
        ...card,
        indicatorId: 3,
        slug: 'ten_dai',
        name: 'y'.repeat(60),
        summary: 'z'.repeat(160),
        category: 'OTHER',
        useCount: 0,
        derivedFrom: null,
    },
];

const comment = {
    commentId: '7',
    author,
    body: '<b>smoke</b> https://example.com/a',
    state: 'VISIBLE',
    createdAt: '2026-12-29T02:00:00Z',
    editedAt: null,
    mine: false,
    byIndicatorAuthor: true,
    replies: [],
    replyCount: 0,
};
const social = {
    indicatorId: '1',
    likeCount: 3,
    viewer: null,
    pinned: null,
    comments: [comment],
    nextBefore: null,
};

/** Trả `true` khi đã trả lời. */
export function library(url, send) {
    const { pathname, searchParams } = new URL(url, 'http://stub');
    if (pathname === '/api/v1/indicators') {
        const q = searchParams.get('q');
        if (q === 'loi') send(500, { code: 'INTERNAL_ERROR' });
        else if (q === 'khongco') send(200, { items: [], nextCursor: null });
        else send(200, { items, nextCursor: '1284:1' });
        return true;
    }
    if (pathname.startsWith('/api/v1/indicator-social/')) {
        // Chỉ báo ẩn công thức: phần cộng đồng hỏng thì trang vẫn đọc được.
        if (pathname.endsWith('/1')) send(200, social);
        else send(500, { code: 'INTERNAL_ERROR' });
        return true;
    }
    if (pathname.startsWith('/api/v1/authors/')) {
        const handle = pathname.slice('/api/v1/authors/'.length);
        if (handle === author.handle)
            send(200, { ...author, bio: '<i>smoke</i>', followerCount: 2, viewer: null });
        else send(404, { code: handle === 'bi_khoa' ? 'AUTHOR_LOCKED' : 'AUTHOR_NOT_FOUND' });
        return true;
    }
    if (!pathname.startsWith('/api/v1/indicators/')) return false;
    const slug = pathname.slice('/api/v1/indicators/'.length);
    if (slug === 'rsi_plus') send(200, detail);
    else if (slug === hiddenCard.slug) send(200, hidden);
    else if (slug === 'da_an') send(200, { ...detail, state: 'UNLISTED' });
    else if (slug === 'da_go') send(404, { code: 'INDICATOR_REMOVED' });
    else if (slug === 'loi_may_chu') send(500, { code: 'INTERNAL_ERROR' });
    else send(404, { code: 'INDICATOR_NOT_FOUND' });
    return true;
}
