/** Từ sau ra trước. */
export type LayerId = 'grid' | 'series' | 'drawings' | 'overlay';

/** Hình vẽ nằm giữa nến và chữ thập: kéo hình không phải vẽ lại nến. */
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
 * Mỗi lớp một canvas và một cờ bẩn riêng. Hàm tạo context truyền vào được, để test dùng bản giả.
 */
export class LayerStack {
    readonly #canvases = new Map<LayerId, HTMLCanvasElement>();
    readonly #contexts = new Map<LayerId, CanvasRenderingContext2D>();
    #dirty = new Set<LayerId>(LAYER_ORDER);

    constructor(container: HTMLElement, contextFactory: ContextFactory = defaultContextFactory) {
        // Canvas đặt vị trí tuyệt đối nên khung chứa phải có `position`; host đã đặt thì giữ.
        if (container.style.position === '') {
            container.style.position = 'relative';
        }

        LAYER_ORDER.forEach((id, index) => {
            const canvas = container.ownerDocument.createElement('canvas');
            canvas.dataset['layer'] = id;
            // Ẩn với trình đọc màn hình.
            canvas.setAttribute('aria-hidden', 'true');
            canvas.style.position = 'absolute';
            canvas.style.left = '0';
            canvas.style.top = '0';
            canvas.style.zIndex = String(index);
            // Sự kiện nghe ở khung chứa.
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
     * Kho điểm ảnh theo px thiết bị, hộp theo px CSS; tỉ lệ áp một lần bằng transform, để mọi hàm
     * vẽ dùng px CSS.
     */
    resize(cssWidth: number, cssHeight: number, dpr: number): void {
        const backingWidth = Math.round(cssWidth * dpr);
        const backingHeight = Math.round(cssHeight * dpr);

        for (const [id, canvas] of this.#canvases) {
            canvas.width = backingWidth;
            canvas.height = backingHeight;
            canvas.style.width = `${cssWidth}px`;
            canvas.style.height = `${cssHeight}px`;
            // Gán width hay height xoá trạng thái context, nên transform phải đặt sau.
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
