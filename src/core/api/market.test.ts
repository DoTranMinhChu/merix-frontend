import { describe, it, expect } from 'vitest';
import { stale, escapeHtml } from './market';
describe('research data presentation', () => {
    it('labels stale and absent dates explicitly', () => {
        const now = Date.parse('2026-10-22T00:00:00Z');
        expect(stale('2026-10-21', now)).toBe(false);
        expect(stale('2026-10-01', now)).toBe(true);
        expect(stale(null, now)).toBe(true);
    });
    it('escapes hostile names before inserting dynamic HTML', () => {
        expect(escapeHtml('<img src=x onerror="x">')).toBe(
            '&lt;img src=x onerror=&quot;x&quot;&gt;',
        );
        expect(escapeHtml("'&")).toBe('&#39;&amp;');
    });
});
