/**
 * 端点基础设施的内部入口(不对外暴露于包根)。
 *
 * - `api-types`:从生成物机械取用的 `ApiData` / `ApiBody`(tasks 2.1);
 * - `naming`:「方法 + 路径」→ 函数名的派生器与 `nameOverrides`(tasks 2.2)。
 *
 * 14 个服务组只读使用这里的导出,不修改这两个文件。
 */

export type { ApiBody, ApiData, ApiMethod, ApiPathKey } from './api-types'
export type {
  EndpointMethod,
  EndpointNameOverrides,
  EndpointOperation,
  HttpMethod,
  NamedEndpoint,
} from './naming'
export {
  ACTION_SEGMENTS,
  HTTP_METHODS,
  deriveEndpointName,
  deriveEndpointNames,
  endpointKey,
  nameOverrides,
} from './naming'