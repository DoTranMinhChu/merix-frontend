/** Paint order, back to front. */
export type LayerId = 'grid' | 'series' | 'drawings' | 'overlay';

/**
 * Drawings sit between the bars and the crosshair: selecting or dragging one
 * must not repaint the series, and the crosshair must stay on top of both.
 */
export const LAYER_ORDER: readonly LayerId[] = ['grid', 'series', 'drawings', 'overlay'];

export type ContextFactory = (canvas: HTMLCanvasElement) => CanvasRenderingContext2D;

const defaultContextFactory: ContextFactory = (canvas) => {
    const context = canvas.getContext('2d');
    if (context === null) {
        throw new Error('BrokerChart requires a 2D canvas context, which this environment denied');
    }
    return context;
};

/**
 * Stacked canvases with independent dirty tracking: candles live on `series`
 * and the crosshair on `overlay`, so moving the pointer repaints only that
 * layer. The context factory is injected so renderers can be tested against
 * a recording fake, with no browser or native canvas binding.
 */
export class LayerStack {
    readonly #canvases = new Map<LayerId, HTMLCanvasElement>();
    readonly #contexts = new Map<LayerId, CanvasRenderingContext2D>();
    #dirty = new Set<LayerId>(LAYER_ORDER);

    constructor(container: HTMLElement, contextFactory: ContextFactory = defaultContextFactory) {
        // Canvases are absolutely positioned, so the container must establish the
        // containing block. Only set it if the host has not chosen one already.
        if (container.style.position === '') {
            container.style.position = 'relative';
        }

        LAYER_ORDER.forEach((id, index) => {
            const canvas = container.ownerDocument.createElement('canvas');
            canvas.dataset['layer'] = id;
            // Decoration, not content: hidden from assistive tech.
            canvas.setAttribute('aria-hidden', 'true');
            canvas.style.position = 'absolute';
            canvas.style.left = '0';
            canvas.style.top = '0';
            canvas.style.zIndex = String(index);
            // Interaction is handled on the container; the canvases must not intercept it.
            canvas.style.pointerEvents = 'none';

            container.append(canvas);
            this.#canvases.set(id, canvas);
            this.#contexts.set(id, contextFactory(canvas));
        });
    }

    context(id: LayerId): CanvasRenderingContext2D {
        const context = this.#contexts.get(id);
        if (context === undefined) {
            throw new RangeError(`LayerStack has no layer "${id}"`);
        }
        return context;
    }

    canvas(id: LayerId): HTMLCanvasElement | undefined {
        return this.#canvases.get(id);
    }

    /**
     * Size every layer. The backing store is in device pixels and the CSS box in
     * CSS pixels; the resulting scale is applied once per layer as a transform,
     * so every renderer downstream can work in CSS pixels and ignore the ratio.
     */
    resize(cssWidth: number, cssHeight: number, dpr: number): void {
        const backingWidth = Math.round(cssWidth * dpr);
        const backingHeight = Math.round(cssHeight * dpr);

        for (const [id, canvas] of this.#canvases) {
            canvas.width = backingWidth;
            canvas.height = backingHeight;
            canvas.style.width = `${cssWidth}px`;
            canvas.style.height = `${cssHeight}px`;
            // Assigning width/height resets the context state, so the transform is
            // applied after, not before.
            this.context(id).setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        this.#dirty = new Set(LAYER_ORDER);
    }

    markDirty(id: LayerId): void {
        this.#dirty.add(id);
    }

    dirtyLayers(): ReadonlySet<LayerId> {
        return this.#dirty;
    }

    clearDirty(): void {
        this.#dirty.clear();
    }

    destroy(): void {
        for (const canvas of this.#canvases.values()) canvas.remove();
        this.#canvases.clear();
        this.#contexts.clear();
        this.#dirty.clear();
    }
}
