export const DIACRITIC = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/**
 * Thay comment bằng khoảng trắng, giữ nguyên số dòng để thông báo trỏ đúng chỗ.
 * Ba dạng: `// …`, `/* … *\/`, và `{/* … *\/}` trong template `.astro`.
 */
export function stripComments(src: string): string {
    const blank = (m: string) => m.replace(/[^\n]/g, ' ');
    return src
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
        .replace(/\/\*[\s\S]*?\*\//g, blank)
        .replace(/(^|[^:])\/\/.*$/gm, (_m, lead: string) => lead);
}

export function hardcodedLines(files: { path: string; src: string }[]): string[] {
    const out: string[] = [];
    for (const f of files) {
        for (const [i, line] of stripComments(f.src).split('\n').entries()) {
            if (DIACRITIC.test(line)) out.push(`${f.path}:${i + 1}`);
        }
    }
    return out;
}
