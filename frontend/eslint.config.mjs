import { readFileSync } from 'node:fs';
import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypeScript from 'eslint-config-next/typescript';

// FSD 레이어. 앞쪽이 아래 레이어이고, 각 레이어는 자기보다 아래 레이어만 가져온다.
// `_app`과 `app`(Next 라우트)은 슬라이스가 없어 같은 레이어 안의 경로 제한을 두지 않는다.
const layers = ['shared', 'entities', 'features', 'widgets', '_pages', '_app', 'app'];
const slicedLayers = ['entities', 'features', 'widgets', '_pages'];

const layerImportRules = layers.map((layer, index) => {
  const forbidden = layers.slice(slicedLayers.includes(layer) ? index : index + 1);
  const patterns = [
    {
      group: slicedLayers.map((sliced) => `@/${sliced}/*/**`),
      message: '슬라이스는 공개 진입점(`@/<레이어>/<슬라이스>`)으로만 가져온다.',
    },
  ];
  if (forbidden.length > 0) {
    patterns.push({
      group: forbidden.map((upper) => `@/${upper}/**`).concat(forbidden.map((upper) => `@/${upper}`)),
      message: slicedLayers.includes(layer)
        ? `${layer}는 같은 레이어의 다른 슬라이스나 위 레이어를 가져오지 않는다. 슬라이스 안에서는 상대 경로를 쓴다.`
        : `${layer}는 위 레이어를 가져오지 않는다.`,
    });
  }
  return {
    files: [`src/${layer}/**/*.{ts,tsx}`],
    rules: { 'no-restricted-imports': ['error', { patterns }] },
  };
});

// 파일과 함수의 크기·복잡도 상한. 상한을 넘던 기존 파일은 eslint-baseline.json의 값까지만 허용한다.
// 기준선 파일을 줄였으면 값을 낮추거나 항목을 지운다. 값을 올리지 않는다.
const sizeLimits = {
  'max-lines': { max: 300, skipBlankLines: true, skipComments: true },
  'max-lines-per-function': { max: 150, skipBlankLines: true, skipComments: true },
  complexity: { max: 20 },
};
const sizeRules = (overrides = {}) =>
  Object.fromEntries(
    Object.entries(sizeLimits).map(([rule, options]) => [rule, ['error', { ...options, max: overrides[rule] ?? options.max }]]),
  );
const sizeBaseline = JSON.parse(readFileSync(new URL('./eslint-baseline.json', import.meta.url), 'utf8'));

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  ...layerImportRules,
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.css.ts'],
    rules: sizeRules(),
  },
  ...Object.entries(sizeBaseline).map(([file, overrides]) => ({ files: [file], rules: sizeRules(overrides) })),
  globalIgnores(['playwright-report/**', 'test-results/**', 'storybook-static/**', 'coverage/**']),
]);
