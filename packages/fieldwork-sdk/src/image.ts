// The `/image` entry point: a page's best images, read through a provider.

export {
  type BestImages,
  type BestImagesOptions,
  bestImages,
  type ImageReader,
} from "./image/best.js";
export {
  type CollectDocument,
  type CollectElement,
  collectImages,
  type ImageCandidate,
  type ImageSource,
} from "./image/collect.js";
export type { BestImage } from "./image/rank.js";
export { type ResolvedOriginal, resolveOriginal } from "./image/resolve.js";
