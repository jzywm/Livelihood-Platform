/**
 * 开发期断言(本包「透传面 / 收窄面」约定的执行器,见 ./README.md §3)。
 *
 * 声明类违规只告警、不抛错:组件按降级行为继续渲染(例如多出的主操作降级为次要操作),
 * 线上不因开发失误白屏;`console.error` 同时是测试的监听点(spy 断言违规被检出)。
 * 生产构建(Vite 对 process.env.NODE_ENV 做静态替换)整段被 Dead-code 消除,不进产物。
 */
export function devAssert(condition: boolean, message: string): void {
  if (process.env.NODE_ENV !== 'production' && !condition) {
    console.error(`[minsheng/ui] ${message}`)
  }
}
