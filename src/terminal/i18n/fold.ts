/** Chữ để so khi tìm: chữ thường, bỏ dấu tiếng Việt; `đ` không tách dấu được nên đổi tay (PF17). */
export function foldVi(text: string): string {
    return text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/\u0111/g, 'd');
}
