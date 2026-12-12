export type FileScrollArea = "code" | "markdown";
export type FileScrollOffset = { top: number; left: number };
export type FileScrollPositions = Partial<Record<FileScrollArea, FileScrollOffset>>;

export function updateFileScrollPosition(
  positions: FileScrollPositions,
  area: FileScrollArea,
  offset: FileScrollOffset
): FileScrollPositions {
  const current = positions[area];
  if (current?.top === offset.top && current.left === offset.left) return positions;
  return { ...positions, [area]: offset };
}