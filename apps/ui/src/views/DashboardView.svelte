<script lang="ts">
  import { type DashboardDto, type ModelsStatisticsDto, type ModelStatisticsDto } from '@schedule-parser/shared';
  import { scaleOrdinal } from 'd3-scale';
  import { BarChart, Legend, PieChart } from 'layerchart';
  import 'layerchart/core.css';
  import { api } from '../api';
  import UploadFile from '../controls/UploadFile.svelte';

  const dashboard = $derived(api.get('api/dashboard').json<DashboardDto>());

  interface TokenMetric {
    id: string;
    label: string;
    getValue: (model: ModelStatisticsDto) => number | null;
  }

  /** Строка модели для графиков; производные поля считаем на клиенте. */
  interface ModelRow {
    model: string;
    /** Количество обращений. */
    count: number;
    /** Количество ошибок. */
    errors: number;
    /** Количество успешных (count - errors). */
    success: number;
    /** Процент успеха 0..100. */
    successRate: number;
    /** Токены только по успешным; avg = total / (count - errors). */
    tokens: { min: number | null; max: number | null; avg: number | null; total: number };
  }

  const COLOR_SUCCESS = '#5cb85c';
  const COLOR_ERRORS = '#d9534f';

  /** Палитра для срезов по моделям. */
  const PALETTE = [
    '#4caf50', '#3b82f6', '#f59e0b', '#8b5cf6'
  ];

  function toRows(models: ModelsStatisticsDto): ModelRow[] {
    return Object.keys(models)
      .sort((a, b) => a.localeCompare(b))
      .map((model) => {
        const { count, errors, tokens } = models[model];
        const success = count - errors;
        const avg = tokens.min === null || success === 0 ? null : tokens.total / success;

        return {
          model,
          count,
          errors,
          success,
          successRate: count > 0 ? (success / count) * 100 : 0,
          tokens: { min: tokens.min, max: tokens.max, avg, total: tokens.total }
        };
      });
  }

  const fmtTokens = (value: number): string =>
    value.toLocaleString('ru-RU', { maximumFractionDigits: 1 });

  const tokenMetrics: TokenMetric[] = [
    { id: 'total', label: 'Потрачено токенов', getValue: token => token.tokens.total },
    {
      id: 'average', label: 'В среднем на запрос', getValue: model => {
        const { count, errors, tokens } = model;
        return tokens.total / (count - errors);
      }
    },
    { id: 'min', label: 'Минимально', getValue: model => model.tokens.min },
    { id: 'max', label: 'Максимально', getValue: model => model.tokens.max }
  ];

  const getColorScale = (rows: ModelRow[]) => scaleOrdinal()
    .domain(rows.map(({ model }) => model))
    .range(PALETTE);
</script>

<section>
  <wired-card>
    <h2 class="m-0 mb-3">Дашборд</h2>

    {#await dashboard}
      <p class="m-0 text-[#777]">Загрузка…</p>
    {:then value}
      {@const rows = toRows(value.models ?? {})}

      {#if rows.length === 0}
        <p class="m-0 text-[#777]">Нет данных по моделям</p>
      {:else}

        <div class="charts">
          <section class="chart">
            <h3 class="m-0 mb-2">Загрузка</h3>
            <div class="pie">
              <UploadFile />
            </div>
          </section>
        </div>

        <div class="charts">
          <section class="chart">
            <h3 class="m-0 mb-2">Обращения</h3>
            <div class="pie">
              <BarChart
                data={rows}
                y="model"
                orientation="horizontal"
                padding={{ left: 108, bottom: 16, right: 8 }}
                seriesLayout="stack"
                props={{ yAxis: { tickLabelProps: { style: 'font-size: 18px' } } }}
                series={[
                { key: 'success', label: 'успешные', color: COLOR_SUCCESS, value: 'success' },
                { key: 'errors', label: 'ошибки', color: COLOR_ERRORS, value: 'errors' }
              ]}
                height={Math.max(160, rows.length * 56 + 48)}
              />
            </div>
          </section>

          <section class="chart">
            <h3 class="m-0 mb-2">Количество токенов</h3>
            <div class="pies">
              {#each tokenMetrics as metric (metric.id)}
                <figure class="pie">
                  <figcaption class="pie-title">{metric.label}</figcaption>
                  <PieChart
                    data={rows.filter((r) => metric.getValue(r) > 0).map((r) => ({ name: r.model, value: metric.getValue(r) }))}
                    key="name"
                    labels={{
                      placement: "centroid",
                      value: ({value}) => fmtTokens(value)
                    }}
                    value="value"
                    cRange={PALETTE}
                    height={180}
                  />
                </figure>
              {/each}
              <p class="m-0 pie-legend">
                <Legend
                  scale={getColorScale(rows)}
                  orientation="vertical"
                  classes={{
                    root: 'flex gap-4',
                    label: 'text-sm'
                  }}
                />
              </p>
            </div>
          </section>
        </div>
      {/if}
    {:catch error}
      <p class="m-0 text-red-700">Ошибка: {error}</p>
    {/await}
  </wired-card>
</section>

<style>
  .charts {
    display: flex;
    flex-direction: column;
    gap: 24px;
    margin-bottom: 24px;
  }

  .pies {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 16px;
  }

  .pie {
    margin: 0;
    border: 1px dashed #ddd;
    border-radius: 8px;
    padding: 10px;
  }

  .pie-title {
    font-weight: 600;
    margin-bottom: 4px;
    word-break: break-all;
  }

  .pie-legend {
    display: flex;
    align-items: center;
    justify-content: center;
  }
</style>
