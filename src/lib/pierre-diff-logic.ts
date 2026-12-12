import { parsePatchFiles, type FileDiffMetadata } from "@pierre/diffs";

export function parseUnifiedPatch(patch: string): FileDiffMetadata[] {
  return parsePatchFiles(patch, { throwOnError: true }).flatMap(({ files }) => files);
}