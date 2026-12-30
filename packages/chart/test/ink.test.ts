import { afterEach, describe, expect, it, vi } from 'vitest';
import { contrast, inkOn } from '../src/ink.js';
import { DARK_THEME, LIGHT_THEME } from '../src/theme.js';

const [DARK, LIGHT] = [DARK_THEME.background, LIGHT_THEME.background];

describe('inkOn: a stored colour as it is drawn on a background', () => {
    it.each([
        ['blue on dark', '#60A5FA', DARK],
        ['white on dark', '#F9FAFB', DARK],
        ['the darkest default on dark', '#B71C1C', DARK],
        ['grey on dark', '#64748B', DARK],
        ['green on white', '#22C55E', LIGHT],
        ['rgba() where no canvas can read it', 'rgba(255, 255, 255, 0.5)', LIGHT],
        ['not a colour', '#12', LIGHT],
    ])('%s stays exactly as chosen', (_name, color, background) => {
        expect(inkOn(color, background)).toBe(color);
    });

    it.each([
        ['white on white', '#FFFFFF', LIGHT],
        ['yellow on white', '#FFEB3B', LIGHT],
        ['amber on white', '#FBBF24', LIGHT],
        ['three digits', '#fff', LIGHT],
        ['black on dark', '#000000', DARK],
        ['navy on dark', '#0B1B3A', DARK],
    ])('%s is moved to at least 3:1', (_name, color, background) => {
        const drawn = inkOn(color, background);
        expect(contrast(color, background)).toBeLessThan(1.8);
        expect(contrast(drawn, background)).toBeGreaterThanOrEqual(3);
    });

    it('keeps the hue and the transparency', () => {
        expect(inkOn('#FFEB3B80', LIGHT)).toMatch(/^#[0-9a-f]{6}80$/);
        const [r, g, b] = [1, 3, 5].map((i) =>
            parseInt(inkOn('#FFEB3B', LIGHT).slice(i, i + 2), 16),
        );
        expect(r).toBeGreaterThan(g!);
        expect(g).toBeGreaterThan(b! * 2);
    });

    it('takes a higher bar for text', () => {
        expect(contrast(inkOn('#22C55E', LIGHT, 4.5), LIGHT)).toBeGreaterThanOrEqual(4.5);
        expect(inkOn('#22C55E', DARK, 4.5)).toBe('#22C55E');
    });
});

describe('a colour a formula names in another CSS form', () => {
    /** What Edge gives back from `fillStyle` for each form. */
    const READ: Record<string, string> = {
        '#010203': '#010203',
        White: '#ffffff',
        'rgb(255,255,255)': '#ffffff',
        'hsl(0 0% 100%)': '#ffffff',
        'rgba(255,255,255,0.9)': 'rgba(255, 255, 255, 0.9)',
        'rgb(34,197,94)': '#22c55e',
    };

    /** `inkOn` of a page: the probe is made once, so each test takes a fresh module. */
    async function onPage() {
        let read = '#000000';
        const context = {
            get fillStyle() {
                return read;
            },
            set fillStyle(value: string) {
                read = READ[value] ?? read;
            },
        };
        vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
        vi.resetModules();
        return (await import('../src/ink.js')).inkOn;
    }
    afterEach(() => vi.unstubAllGlobals());

    it.each(['White', 'rgb(255,255,255)', 'hsl(0 0% 100%)'])(
        '%s is seen on white like #ffffff',
        async (color) => {
            const inkOn = await onPage();
            expect(inkOn(color, LIGHT)).toBe(inkOn('#ffffff', LIGHT));
            expect(inkOn(color, DARK)).toBe(color);
        },
    );

    it('keeps the transparency, a readable colour and an unknown word', async () => {
        const inkOn = await onPage();
        expect(inkOn('rgba(255,255,255,0.9)', LIGHT)).toMatch(/^#(?!ffffff)[0-9a-f]{6}e6$/);
        expect(inkOn('rgb(34,197,94)', LIGHT)).toBe('rgb(34,197,94)');
        expect(inkOn('nocolour', LIGHT)).toBe('nocolour');
    });
});
