<script lang="ts">
  import type { JobDto } from '@schedule-parser/shared';

  interface JobStatusProps {
    status?: JobDto['status'];
    link?: string;
  }

  const { status, link }: JobStatusProps = $props();
</script>

<a href={link}>
  {#if status === 'new'}
    <mwc-icon class="">circle</mwc-icon>
  {:else if status === 'processing'}
    <mwc-icon class="">schedule</mwc-icon>
  {:else if status === 'pending'}
    <mwc-icon class="">run_circle</mwc-icon>
  {:else if status === 'done'}
    <mwc-icon class="text-green-700">check_circle</mwc-icon>
  {:else if status === 'error'}
    <mwc-icon class="text-red-700" title="error">error</mwc-icon>
  {/if}
</a>
