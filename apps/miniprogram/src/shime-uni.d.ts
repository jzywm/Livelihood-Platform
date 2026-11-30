export {}

declare module 'vue' {
  type Hooks = App.AppInstance & Page.PageInstance
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- 模块增强必须保持 interface 形态(与 vue 原声明合并),空成员是唯一合法写法
  interface ComponentCustomOptions extends Hooks {}
}
