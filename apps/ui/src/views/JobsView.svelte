<script lang="ts">
  import type { JobDto, PageDto } from '@schedule-parser/shared';
  import dayjs from 'dayjs';
  import RelativeTime from 'dayjs/plugin/relativeTime';
  import { p } from '../router';
  import type { ParseJob } from '@schedule-parser/db';
  import Pagination from '../controls/Pagination.svelte';
  import { api } from '../api';
  import { searchParams } from 'sv-router';
  import JobStatus from '../controls/JobStatus.svelte';

  dayjs.extend(RelativeTime);

  let currentPage = $state(1);
  let pageSize = 25;

  type FormFilters = {
    fileName?: string;
    type?: string;
    status?: string;
  };

  const filterNames = ['fileName', 'type', 'status'] as const;

  /** Значения фильтров хранятся в URL, а не в локальном состоянии. */
  const formFilters: FormFilters = $derived({
    fileName: getFilter('fileName'),
    type: getFilter('type'),
    status: getFilter('status')
  });

  function getFilter(name: keyof FormFilters) {
    const value = searchParams.get(name);
    return value === null ? undefined : String(value);
  }

  function setFilter(name: keyof FormFilters, value: string | undefined) {
    if (value) {
      searchParams.set(name, value);
    } else {
      searchParams.delete(name);
    }
  }

  function clearFilters() {
    for (const name of filterNames) {
      searchParams.delete(name);
    }
  }

  /** Клик по встроенному крестику wired-search-input не порождает change,
   *  поэтому очищаем фильтр вручную по клику на внутреннюю кнопку. */
  function handleSearchClick(event: MouseEvent) {
    if (event.composedPath()[0] instanceof HTMLButtonElement) {
      setFilter('fileName', undefined);
    }
  }

  const jobsPromise = $derived(api.get('api/jobs/all', {
    searchParams: {
      ...formFilters,
      from: (currentPage - 1) * pageSize,
      pageSize
    }
  }).json<PageDto<JobDto>>());

  const getModel = (job: JobDto) => (job as ParseJob).model;
  const getIteration = (job: JobDto) => (job as ParseJob).parseAttempt;
</script>

<section>
  <wired-card>
    {#await jobsPromise}
    {:then jobs}
      <h2 class="m-0 mb-3">Джобы ({jobs.total})</h2>

      <div class="filters">
        <wired-search-input
          class="w-100"
          placeholder="изображение"
          value={formFilters.fileName ?? ''}
          onchange={(e) => setFilter('fileName', e.currentTarget.value)}
          onclick={handleSearchClick} />
        <wired-combo
          placeholder="тип"
          selected={formFilters.type}
          onselected={(e) => setFilter('type', e.detail.selected)}>
          <wired-item>&nbsp;</wired-item>
          <wired-item value="check">проверка</wired-item>
          <wired-item value="parse">парсинг</wired-item>
          <wired-item value="schedule">расписание</wired-item>
          <wired-item value="upload">загрузка</wired-item>
        </wired-combo>
        <wired-combo
          placeholder="статус"
          selected={formFilters.status}
          onselected={(e) => setFilter('status', e.detail.selected)}>
          <wired-item>&nbsp;</wired-item>
          <wired-item value="new">новый</wired-item>
          <wired-item value="processing">в работе</wired-item>
          <wired-item value="pending">ждет</wired-item>
          <wired-item value="done">выполнен</wired-item>
          <wired-item value="error">ошибка</wired-item>
        </wired-combo>
        <wired-button onclick={clearFilters}>Очистить</wired-button>
      </div>

      <table class="w-full">
        <thead>
        <tr class="text-center">
          <th>#</th>
          <th>дата</th>
          <th>тип</th>
          <th>статус</th>
          <th>длительность</th>
          <th>детали</th>
          <th></th>
        </tr>
        </thead>
        <tbody>
        {#each jobs.pages as job, i (`${job.id}`)}
          <tr class="bg-gray-100 text-center">
            <td>
              {pageSize*(currentPage - 1) + i + 1}.
            </td>
            <td><a href={p('/job', { search: { id: job.id } })}>
              {dayjs(job.startAt).format('DD MMM hh:mm:ss')}
            </a>
            </td>
            <td>{job.type}</td>
            <td><JobStatus status={job.status} /></td>
            <td>
              {dayjs(job.startAt).to(job.finishedAt, true)}
            </td>
            <td>
              {getModel(job)}
              {getIteration(job)}
            </td>
          </tr>
        {/each}
        </tbody>
      </table>
      <Pagination bind:currentPage totalPages="{Math.ceil(jobs.total / pageSize)}" />
    {:catch error}
      Ошибка: {error}
    {/await}
  </wired-card>
</section>

<style>
  .filters {
    border: 1px dashed #ddd;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .filters > * {
    padding: 0;
    line-height: 16px;
  }

  wired-combo {
    position: relative;
  }

  wired-combo:not([selected])::before,
  wired-combo[selected='']::before {
    content: attr(placeholder);
    position: absolute;
    left: 8px;
    top: 8px;
    z-index: 1;
    color: #777;
    pointer-events: none;
  }
</style>
