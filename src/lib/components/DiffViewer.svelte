<script lang="ts">
  import PierreCodeSurface from "./PierreCodeSurface.svelte";

  let { diff }: { diff: string } = $props();
</script>

<PierreCodeSurface {diff} />
