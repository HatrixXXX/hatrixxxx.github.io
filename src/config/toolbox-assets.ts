const revision = '20261016-v20';

// Keep DOM images and WebGL textures on the same cache key.
export const toolboxAssetUrl = (file: string): string => `/assets/toolbox/${file}?v=${revision}`;
