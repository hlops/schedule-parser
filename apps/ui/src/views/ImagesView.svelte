<script lang="ts">
  import { api } from '../api';
  import { type ImageStatusDto, type PageDto } from '@schedule-parser/shared';
  import Pagination from '../controls/Pagination.svelte';
  import JobStatus from '../controls/JobStatus.svelte';

  let currentPage = $state(1);
  let pageSize = 7;

  const jobTypes = ['check', 'parse', 'schedule', 'upload'] as const;

  const imagesPromise = $derived(api.get('api/images', {
    searchParams: {
      from: (currentPage - 1) * pageSize,
      pageSize
    }
  }).json<PageDto<ImageStatusDto>>());
</script>

<section>
  <wired-card>
    {#await imagesPromise}
    {:then images}
      <h2 class="m-0 mb-3">Загрузки ({images.total})</h2>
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
        {#each images.pages as image, i (`${image?.fileName}`)}
          <tr class="text-center">
            <td>
              <a href={`jobs?fileName=${image.fileName}`}>
              {pageSize*(currentPage - 1) + i + 1}.
              </a>
            </td>
            <td>
              <a
                href={`images/${image.fileName}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Открыть картинку ${image.fileName}`}
              >
                <wired-image elevation={2} src={`uploads/${image.fileName}`}
                             class="w-100 text-gray-400"></wired-image>
              </a>
            </td>
            {#each jobTypes as type (type)}
              <td>
                <JobStatus status={image.states[type]} link={`jobs?fileName=${image.fileName}&type=${type}`} />
              </td>
            {/each}
          </tr>
        {/each}
        </tbody>
      </table>
      <Pagination bind:currentPage totalPages="{Math.ceil(images.total / pageSize)}" />
    {:catch error}
      Ошибка: {error}
    {/await}
  </wired-card>
</section>
