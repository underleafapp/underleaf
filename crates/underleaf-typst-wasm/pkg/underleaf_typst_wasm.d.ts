/* tslint:disable */
/* eslint-disable */

export class Engine {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Adds a font file (a collection may hold several). Fonts added after the first layout are ignored.
     */
    addFont(data: Uint8Array | number[]): void;
    /**
     * Lays the document out and returns where every block and line went, as JSON.
     */
    layout(document: string): string;
    constructor();
    /**
     * A page of the last layout (1-based) as a PNG.
     */
    pagePng(page: number, ppi: number): Uint8Array;
    /**
     * The last layout as a PDF.
     */
    pdf(): Uint8Array;
    removeFigure(id: string): void;
    /**
     * A rendered figure (SVG text or an image data URL) for a node.
     */
    setFigure(id: string, figure: string): void;
    /**
     * An image the document refers to by `url` (the editor sends each one once).
     */
    setImage(url: string, bytes: Uint8Array | number[]): void;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_engine_free: (a: number, b: number) => void;
    readonly engine_addFont: (a: number, b: number, c: number) => void;
    readonly engine_layout: (a: number, b: number, c: number, d: number) => void;
    readonly engine_new: () => number;
    readonly engine_pagePng: (a: number, b: number, c: number, d: number) => void;
    readonly engine_pdf: (a: number, b: number) => void;
    readonly engine_removeFigure: (a: number, b: number, c: number) => void;
    readonly engine_setFigure: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly engine_setImage: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly __wbindgen_export: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_export2: (a: number, b: number) => number;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export3: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export4: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
