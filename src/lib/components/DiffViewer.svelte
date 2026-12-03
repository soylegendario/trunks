<script lang="ts">
  import PierreCodeSurface from "./PierreCodeSurface.svelte";
  import type { FileScrollOffset } from "$lib/file-view-logic";

  let {
    diff,
    scrollPosition = { top: 0, left: 0 },
    onScrollPositionChange,
  }: {
    diff: string;
    scrollPosition?: FileScrollOffset;
    onScrollPositionChange?: (position: FileScrollOffset) => void;
  } = $props();
</script>

<PierreCodeSurface {diff} {scrollPosition} {onScrollPositionChange} />
