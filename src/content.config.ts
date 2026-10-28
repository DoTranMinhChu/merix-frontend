/**
 * Content collection cho **văn xuôi dài theo locale**.
 *
 * # Vì sao `methodology` không nằm trong catalog i18n
 *
 * Catalog (`src/core/i18n/vi.ts`) là khoá–giá trị, và nó đúng cho nhãn, nút, câu thông báo: thứ
 * ngắn, lặp lại, và có chỗ dùng cố định. Trang phương pháp luận thì khác — vài trăm từ có cấu
 * trúc mục, danh sách, nhấn mạnh riêng. Nhét nó vào catalog cho ra hàng chục khoá
 * `methodology.para17` mà không ai đọc nổi, và **bản dịch sẽ mất mạch** vì người dịch nhìn từng
 * mảnh rời chứ không nhìn cả bài.
 *
 * Nên mỗi locale có một file Markdown trọn vẹn. Người dịch đọc cả bài, và có thể viết lại một
 * đoạn cho tự nhiên trong ngôn ngữ của họ thay vì bám câu tiếng Việt.
 *
 * # Ràng buộc: thiếu một locale là lỗi lúc build
 *
 * `methodology.astro` tra theo `id` bằng chính mã locale. Thiếu `en.md` thì truy vấn trả
 * `undefined`, và trang **ném lỗi** thay vì lặng lẽ rơi về tiếng Việt — rơi về im lặng là cách
 * một bản dịch thiếu sống sót qua mọi vòng rà soát.
 */
import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const methodology = defineCollection({
    loader: glob({ pattern: '*.md', base: './src/content/methodology' }),
    schema: z.object({
        /** Tiêu đề trang, đi vào `<title>` và `og:title`. */
        title: z.string(),
        /** Mô tả meta. */
        description: z.string(),
        /** Dòng nhỏ phía trên tiêu đề. */
        eyebrow: z.string(),
        /** Tiêu đề lớn trên đầu trang. */
        heading: z.string(),
        /** Câu dẫn dưới tiêu đề. */
        lede: z.string(),
        /** Chữ của liên kết quay lại ở cuối bài. */
        backLink: z.string(),
    }),
});

export const collections = { methodology };
