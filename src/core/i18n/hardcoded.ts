/**
 * Phép dò chữ hiển thị gõ cứng, dùng chung cho test của `core/i18n` và `terminal/i18n`.
 *
 * Comment tiếng Việt có dấu được ADR-033 cho phép; thứ bị cấm là chữ **hiển thị** gõ thẳng.
 */

/** Một ký tự có dấu tiếng Việt. */
export const DIACRITIC = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/**
 * Xoá nội dung comment, **giữ nguyên số dòng**.
 *
 * Ba dạng comment tồn tại trong một file `.astro`, và phép dò cũ chỉ biết hai:
 *
 * - `// …` và `/* … *\/` trong frontmatter;
 * - `{/* … *\/}` trong **template** — comment của chính Astro, không bao giờ tới trình duyệt.
 *
 * Dạng thứ ba là dạng bị bỏ sót, và nó chiếm toàn bộ 15 dòng cuối cùng của mốc admin: mười lăm
 * lời giải thích *vì sao một cột được trình bày như vậy*, bị đếm như thể chúng là chữ hiển thị.
 * Hệ quả nếu không sửa: cách duy nhất để hạ mốc về 0 là **xoá tài liệu**, và một phép đo thưởng
 * cho việc xoá tài liệu là một phép đo sai.
 *
 * Thay bằng khoảng trắng thay vì cắt bỏ, để số dòng trong thông báo vẫn trỏ đúng chỗ.
 */
export function stripComments(src: string): string {
    const blank = (m: string) => m.replace(/[^\n]/g, ' ');
    return src
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
        .replace(/\/\*[\s\S]*?\*\//g, blank)
        .replace(/(^|[^:])\/\/.*$/gm, (_m, lead: string) => lead);
}

/**
 * Đếm dòng có chữ tiếng Việt **ngoài comment** trong một tập file.
 *
 * Comment tiếng Việt có dấu được ADR-033 cho phép; thứ bị cấm là chữ **hiển thị** gõ thẳng.
 */
export function hardcodedLines(files: { path: string; src: string }[]): string[] {
    const out: string[] = [];
    for (const f of files) {
        for (const [i, line] of stripComments(f.src).split('\n').entries()) {
            if (DIACRITIC.test(line)) out.push(`${f.path}:${i + 1}`);
        }
    }
    return out;
}
