/// <reference types="vite/client" />

declare module '*.vue' {
  import { DefineComponent } from 'vue'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-empty-object-type -- 通配 *.vue 模块必须与 DefineComponent 的默认泛型同形,`{}` 与 `any` 是官方 shim 写法
  const component: DefineComponent<{}, {}, any>
  export default component
}
