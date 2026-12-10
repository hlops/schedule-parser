<script lang="ts">
  import { api } from '../api';
  import { type ImageStatusDto, type PageDto } from '@schedule-parser/shared';
  import Pagination from '../controls/Pagination.svelte';
  import JobStatus from '../controls/JobStatus.svelte';
  import { p } from '../router';

  let currentPage = $state(1);
  let pageSize = 7;

  const jobTypes = ['check', 'parse', 'schedule', 'upload'] as const;

  const uploadsPromise = $derived(api.get('api/images', {
    searchParams: {
      from: (currentPage - 1) * pageSize,
      pageSize
    }
  }).json<PageDto<ImageStatusDto>>());
</script>

<section>
  <wired-card>
    {#await uploadsPromise}
    {:then uploads}
      <h2 class="m-0 mb-3">Загрузки ({uploads.total})</h2>
      <table class="w-full">
        <thead>
        <tr class="text-center">
          <th class="text-center">#</th>
          <th>картинка</th>
          <th>проверка</th>
          <th>парсинг</th>
          <th>расписание</th>
          <th>загрузка</th>
          <th></th>
        </tr>
        </thead>
        <tbody>
        {#each uploads.pages as upload, i (`${upload?.fileName}`)}
          <tr class="text-center">
            <td>
              <a href={`jobs?fileName=${upload.fileName}`}>
              {pageSize*(currentPage - 1) + i + 1}.
              </a>
            </td>
            <td>
              <a
                href={`uploads/${upload.fileName}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Открыть картинку ${upload.fileName}`}
              >
                <wired-image elevation={2} src={`uploads/${upload.fileName}`}
                             class="w-100 text-gray-400"></wired-image>
              </a>
            </td>
            {#each jobTypes as type (type)}
              <td>
                <JobStatus status={upload.states[type]} link={`jobs?fileName=${upload.fileName}&type=${type}`} />
              </td>
            {/each}
          </tr>
        {/each}
        </tbody>
      </table>
      <Pagination bind:currentPage totalPages="{Math.ceil(uploads.total / pageSize)}" />
    {:catch error}
      Ошибка: {error}
    {/await}
  </wired-card>
</section>
