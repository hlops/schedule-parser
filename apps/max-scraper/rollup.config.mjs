import {fileURLToPath} from 'node:url';
import typescript from '@rollup/plugin-typescript';
import terser from '@rollup/plugin-terser';
import metablock from 'rollup-plugin-userscript-metablock';
import pkg from './package.json' with {type: 'json'};
import metaBase from './meta.json' with {type: 'json'};

const {MINIFY, DEV, STABLE} = process.env;
const DEV_URL = 'http://127.0.0.1:8788/max_scraper.user.js';

/**
 * Базовый URL API, вшивается в юзерскрипт при сборке (в браузере нет process.env).
 * Хост добавляется в метаблок как @connect, иначе Tampermonkey не пустит запросы.
 */
const API_URL = (process.env.PARSER_API_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const API_HOST = new URL(API_URL).hostname;

/** Подстановка process.env.PARSER_API_URL в бандл. */
const envReplace = {
  name: 'env-replace',
  transform(code) {
    return {
      code: code.replaceAll('process.env.PARSER_API_URL', API_URL),
      map: null,
    };
  },
};

/**
 * rollup-plugin-userscript-metablock читает `file` относительно process.cwd().
 * При обычной сборке Nx запускает `rollup -c` с cwd = корень проекта, но при
 * построении графа проектов (nx build/graph) конфиг эвалюируется из корня
 * воркспейса — и относительный './meta.json' не находится. Поэтому даём
 * абсолютный путь через расположение самого конфига.
 */
const metaFile = fileURLToPath(new URL('./meta.json', import.meta.url));

/**
 * Версия для метаблока: `0.1.0.<unix-секунды>`, то есть `package.json` при сборке
 * не меняется, а `@version` растёт на каждом запуске сборки.
 *
 * Штамп — четвёртый ЧИСЛОВОЙ сегмент: Tampermonkey раскладывает версию на 16 под-сегментов
 * и сравнивает чётные численно, а нечётные (буквы) посимвольно. Из-за этого буквенный
 * суффикс вида `0.1.0-dev.123` TM посчитал бы СТАРШЕ, чем `0.1.0`, и не поставил бы обновление.
 *
 * Сборка с `STABLE=true` (`npm run build:release`) отдаёт версию из `package.json` как есть.
 */
const stamp = Math.floor(Date.now() / 1000);
const version = STABLE === 'true' ? pkg.version : `${pkg.version}.${stamp}`;

/**
 * Плагин метаблока нормализует `@version` через semver и теряет четвёртый сегмент
 * (`0.1.0.1789884248` -> `0.1.0`, в логе «version can be transform to ...»; `validator: 'off'`
 * это не отключает). Поэтому версию дописываем сами — сразу после того, как баннер готов.
 */
const stampVersion = (value) => ({
  name: 'stamp-version',
  renderChunk: (code) => {
    if (!/^\/\/ @version/m.test(code)) {
      throw new Error('stampVersion: в баннере нет строки @version — проверьте meta.json');
    }
    return {code: code.replace(/^\/\/ @version.*$/m, `// @version     ${value}`)};
  },
});

export default {
  input: 'src/main.ts',
  output: {
    file: 'dist/max_scraper.user.js',
    format: 'es',
    generatedCode: {
      arrowFunctions: true,
      constBindings: true,
      objectShorthand: true,
      symbols: true,
    },
  },
  treeshake: {moduleSideEffects: false},
  plugins: [
    typescript(),
    envReplace,
    ...(MINIFY === 'true' ? [terser({format: {comments: false}})] : []),
    metablock({
      file: metaFile,
      override: {
        version: pkg.version,
        connect: [...metaBase.connect, API_HOST],
        ...(DEV ? {downloadURL: DEV_URL, updateURL: DEV_URL} : {}),
      },
    }),
    stampVersion(version),
  ],
};
