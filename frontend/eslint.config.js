// @ts-check
const eslint = require('@eslint/js');
const { defineConfig, globalIgnores } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');
const sheriff = require('@softarc/eslint-plugin-sheriff');

module.exports = defineConfig([
  globalIgnores(['src/app/api/**', 'dist/**', 'coverage/**']), // generated client (ADR-010)
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix: 'app', style: 'camelCase' }],
      '@angular-eslint/component-selector': ['error', { type: 'element', prefix: 'app', style: 'kebab-case' }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      // Outdated patterns from the angular-expertise pack:
      '@angular-eslint/no-input-rename': 'error',
      '@angular-eslint/prefer-signals': 'error',
      '@angular-eslint/prefer-standalone': 'error',
      '@angular-eslint/prefer-inject': 'error',
      // Security and time rules (threat T-5, ADR-003): no raw HTML sinks, and no browser-zone date formatting.
      'no-restricted-syntax': [
        'error',
        {
          selector: 'MemberExpression[property.name=/^(innerHTML|outerHTML)$/]',
          message: 'No raw HTML sinks. Bind text, or sanitise through Angular templates (T-5).',
        },
        {
          selector: 'CallExpression[callee.property.name=/^bypassSecurityTrust/]',
          message: 'bypassSecurityTrust* is banned (T-5).',
        },
        {
          selector:
            "CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/]:not(:has(Property[key.name='timeZone']))",
          message: 'Format studio times with formatStudioDate or pass an explicit timeZone (ADR-003).',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@angular/common',
              importNames: ['CommonModule', 'NgClass', 'NgStyle', 'NgIf', 'NgFor'],
              message: 'Use built-in control flow and [class]/[style] bindings.',
            },
            {
              name: '@angular/forms',
              importNames: ['FormsModule', 'ReactiveFormsModule', 'FormBuilder', 'NonNullableFormBuilder'],
              message: 'Use Signal Forms (ADR-011).',
            },
            {
              name: '@angular/core',
              importNames: ['HostBinding', 'HostListener', 'Input', 'Output', 'NgZone'],
              message: 'Use host: {}, input(), output(); the app is zoneless.',
            },
          ],
        },
      ],
    },
  },
  {
    // Module boundaries from sheriff.config.ts
    files: ['src/**/*.ts'],
    extends: [sheriff.configs.all],
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {
      '@angular-eslint/template/prefer-control-flow': 'error',
      '@angular-eslint/template/prefer-self-closing-tags': 'error',
      '@angular-eslint/template/no-inline-styles': 'error',
    },
  },
]);
