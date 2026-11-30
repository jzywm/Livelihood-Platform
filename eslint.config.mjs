import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import prettierConfig from 'eslint-config-prettier'

// 无障碍规则取 flatConfigs(插件 6.9+ 提供),旧版回落到 configs.recommended.rules
const jsxA11yRules = jsxA11y.flatConfigs?.recommended?.rules ?? jsxA11y.configs.recommended.rules

// ── 门禁规则(design.md D9:把文档约定落成可执行的门禁)────────────────────────────
// 对应 spec「组件库与主题的唯一入口」「服务端数据访问的唯一通道」两条 Requirement 的阻断点。
const UI_LAYER_HINT =
  '请改用 @minsheng/ui 的封装组件(页面不得直连 antd),见 apps/docs/03-组件与交互规范.md:7'
const REQUEST_LAYER_HINT =
  '页面不得直接发请求,请改经 @minsheng/api-client 的 request() 统一请求,见 apps/docs/05-前端工程与代码约束.md §6 §7'

// 规则 1:禁止直连第三方组件库(含其子路径与 @ant-design/* 家族)
const restrictedImports = [
  'error',
  {
    patterns: [
      { group: ['antd', 'antd/*'], message: UI_LAYER_HINT },
      { group: ['@ant-design/*', '@ant-design/**'], message: UI_LAYER_HINT },
      { group: ['axios', 'axios/*'], message: REQUEST_LAYER_HINT },
    ],
  },
]

// 规则 2:禁止页面目录内直接发起网络请求(标识符与 window/globalThis 属性两条路径都堵)
const restrictedNetwork = {
  'no-restricted-globals': [
    'error',
    { name: 'fetch', message: REQUEST_LAYER_HINT },
    { name: 'XMLHttpRequest', message: REQUEST_LAYER_HINT },
  ],
  'no-restricted-properties': [
    'error',
    { object: 'window', property: 'fetch', message: REQUEST_LAYER_HINT },
    { object: 'globalThis', property: 'fetch', message: REQUEST_LAYER_HINT },
  ],
}

// 规则 3(小程序端,与规则 2 同构):页面目录内禁止直连小程序网络 API
const MINI_PROGRAM_REQUEST_HINT =
  '页面不得直连 uni.request / wx.request,请改经 apps/miniprogram/src/request 的统一请求层,见 miniprogram-runtime spec「统一请求出口与鉴权注入」'
const restrictedMiniProgramNetwork = {
  'no-restricted-properties': [
    'error',
    { object: 'uni', property: 'request', message: MINI_PROGRAM_REQUEST_HINT },
    { object: 'wx', property: 'request', message: MINI_PROGRAM_REQUEST_HINT },
  ],
}

// 组件库层受限导入(任务 1.2、spec「装配与展示分离」):antd 仍放行,但三禁令生效
const UI_NO_ROUTER_HINT =
  'packages/ui 不得依赖路由环境(react-router*):装配在 apps/pc,组件只接受数据与回调(spec「装配与展示分离」)'
const UI_NO_ROLE_HINT =
  'packages/ui 不得导入角色常量(Role/ROUTE_SCOPE 族):角色判定属于应用装配层(spec「装配与展示分离」)'
const UI_NO_APP_ESCAPE_HINT =
  'packages/ui 不得经相对路径引用应用层代码(apps/*):依赖方向不可倒置'
const uiLayerRestrictedImports = [
  'error',
  {
    patterns: [
      {
        group: ['react-router', 'react-router/*', 'react-router-dom', 'react-router-dom/*'],
        message: UI_NO_ROUTER_HINT,
      },
      {
        group: ['@minsheng/shared', '@minsheng/shared/*'],
        importNames: ['Role', 'ROLE_VALUES', 'isRole', 'ROUTE_SCOPE'],
        message: UI_NO_ROLE_HINT,
      },
      { regex: '(?:\\.\\./)+apps/', message: UI_NO_APP_ESCAPE_HINT },
    ],
  },
]

export default tseslint.config(
  {
    // apps/miniprogram 是 uni-app(Vue 3)工程:逻辑层(ts/js)已纳入门禁,
    // 仅排除 `.vue` 模板(本仓无 vue-eslint 解析器,正确性由逐页点验清单兜底,见 design.md D8)
    // apps/pc/electron 为 Electron 主进程 CJS 脚本,不属前端源码门禁范围
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/target/**',
      'apps/miniprogram/**/*.vue',
      'apps/pc/electron/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    // js 规则中的这两条交给 TS 版本处理,避免对 TS 语法误报
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
    },
  },
  {
    files: ['**/*.tsx'],
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11yRules,
      // recommended 未默认开启:可交互控件必须带可访问名称(tasks 4.1 的验收点)
      'jsx-a11y/control-has-associated-label': 'error',
    },
  },
  {
    // 规则 1 作用域:页面层 + 除封装层外的公共包
    files: ['apps/pc/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': restrictedImports },
  },
  {
    // 规则 2 作用域:页面层(公共请求层另见下方豁免)
    files: ['apps/pc/**/*.{ts,tsx}'],
    rules: restrictedNetwork,
  },
  {
    // 规则 3 作用域:小程序页面目录。唯一合法发起处是 src/request/**(统一请求层)
    // 与 src/demo/**(演示数据通道,同签名替身),两者都在本作用域之外,不会被误伤。
    files: ['apps/miniprogram/src/pages/**/*.{ts,js}'],
    rules: restrictedMiniProgramNetwork,
  },
  {
    // 豁免:packages/ui 是第三方组件库的二次封装层,它必须能引用 antd;
    // 但三禁令继续生效(任务 1.2):路由环境、角色常量、相对路径逃逸应用层。
    files: ['packages/ui/src/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': uiLayerRestrictedImports },
  },
  {
    // 豁免:packages/api-client 是唯一请求通道,fetch 在此内部合法
    files: ['packages/api-client/src/**/*.{ts,tsx}'],
    rules: { 'no-restricted-globals': 'off', 'no-restricted-properties': 'off' },
  },
  {
    // 豁免(design.md D7):axios 只允许出现在传输层这一个目录,用于替换底层传输实现;
    // 本包其余文件与全部页面目录继续禁止导入 axios,避免出现第二个请求通道。
    files: ['packages/api-client/src/transport/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': 'off' },
  },
  prettierConfig,
)
