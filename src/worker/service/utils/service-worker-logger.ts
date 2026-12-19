import type { RequestMessage } from '@/utils/worker/types'
import type { StaticResource } from './static-resource-policy'

export type StaticResourceOperation =
  | 'hit'
  | 'stored'
  | 'stale'
  | 'cancelled'
  | 'network'
  | 'open-error'
  | 'match-error'
  | 'delete-error'
  | 'put-error'
  | 'fetch-error'
  | 'response-error'

const failureLabels: Partial<Record<StaticResourceOperation, string>> = {
  'open-error': '打开缓存库失败',
  'match-error': '查询缓存失败',
  'delete-error': '删除缓存条目失败',
  'put-error': '写入缓存失败',
  'fetch-error': '回源失败',
  'response-error': '处理资源响应失败',
}

// 异常消息和自定义名称都可能包含带凭据的 URL，只输出已知名称和固定说明。
const errorHints = new Map([
  ['AbortError', '操作已取消'],
  ['InvalidStateError', '当前状态不允许此操作'],
  ['NetworkError', '请检查网络连接'],
  ['NotFoundError', '目标不存在'],
  ['QuotaExceededError', '请检查站点存储配额和可用空间'],
  ['SecurityError', '请检查浏览器的站点权限'],
  ['TimeoutError', '操作超时'],
  ['TypeError', '请检查请求和响应是否符合接口要求'],
])

export const describeServiceWorkerError = (error: unknown, fetching = false) => {
  const name = error instanceof Error || error instanceof DOMException ? error.name : 'Error'
  if (fetching && name === 'TypeError') {
    return 'TypeError，请在网络面板检查连接、跨域策略和代理设置'
  }
  const hint = errorHints.get(name)
  return hint ? `${name}，${hint}` : 'Error'
}

const resourceLog = (
  resource: StaticResource,
  operation: StaticResourceOperation,
  detail?: unknown,
): AppServiceWorker.EventMap['log']['args'] => {
  const prefix = `${resource} ${operation}`
  if (operation === 'cancelled') return ['info', `${prefix} 请求已取消`]
  if (operation === 'stale') {
    return [
      'info',
      `${prefix} 回源失败，已使用过期缓存（${describeServiceWorkerError(detail, true)}）`,
    ]
  }
  const failure = failureLabels[operation]
  if (failure) {
    const reason = describeServiceWorkerError(detail, operation === 'fetch-error')
    return ['error', `${prefix} ${failure}（${reason}）`]
  }
  if (typeof detail !== 'number' || !Number.isInteger(detail) || detail < 0 || detail > 599) {
    return ['info', prefix]
  }
  if (operation === 'network' && detail >= 400) {
    return ['error', `${prefix} 回源返回 HTTP ${detail}`]
  }
  return ['info', `${prefix} ${detail}`]
}

export const logStaticResource = async (
  clients: Pick<Clients, 'get'>,
  clientId: string,
  resource: StaticResource,
  operation: StaticResourceOperation,
  detail?: unknown,
) => {
  const args = resourceLog(resource, operation, detail)
  try {
    const client = clientId ? await clients.get(clientId) : undefined
    if (client?.type === 'window') {
      client.postMessage({
        id: crypto.randomUUID(),
        type: 'request',
        channel: 'log',
        args,
      } satisfies RequestMessage<AppServiceWorker.EventMap['log']['args']>)
      return
    }
  } catch {
    // 请求来源可能已经关闭，诊断投递失败不影响响应。
  }
  // 图集等请求来自专用 Worker，没有能接收页面日志的窗口。
  if (args[0] === 'error') console.error('[服务线程]', args[1])
}
