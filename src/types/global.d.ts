// Global type declarations for custom window/globalThis properties

declare global {
  interface Window {
    __postMetadataCache?: Map<string, any>;
    __lightboxMetadataCache?: Map<string, any>;
    __attachLightboxListeners?: () => void;
    renderMathInElement?: (container: HTMLElement, options?: any) => void;
    C2PAEmbedConfig?: Record<string, unknown>;
    C2PAEmbed?: {
      open: (image: HTMLImageElement | string) => Promise<unknown> | unknown;
      verify: (image: HTMLImageElement | string) => Promise<Record<string, any>>;
      mini: (image: HTMLImageElement | string) => Promise<Record<string, any>>;
      init: (config?: Record<string, unknown>) => unknown;
    };
  }

  var __postMetadataCache: Map<string, any> | undefined;
  var __lightboxMetadataCache: Map<string, any> | undefined;
  var __attachLightboxListeners: (() => void) | undefined;
}

export {};
