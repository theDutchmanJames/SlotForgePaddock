// The renderer-facing media module is the media registry (kept as its own name for callers).
import type { MediaRegistryApi } from './media-registry.cjs';
module.exports = require('./media-registry.cjs');
export type RendererMediaApi = MediaRegistryApi;
