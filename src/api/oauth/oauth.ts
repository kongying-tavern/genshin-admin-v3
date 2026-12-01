import { createAlova } from 'alova'
import fetchAdapter from 'alova/fetch'
import VueHook from 'alova/vue'
import { useUserStore } from '@/stores'

interface OAuthResponseError {
  error?: boolean | string
  message?: unknown
  error_description?: unknown
  errorData?: unknown
}

/**
 * OAuth 专用的 alova 实例。
 *
 * 刻意与 `@/api/alova` 的共享实例分离：登录/刷新端点不能套用
 * `createClientTokenAuthentication` 的请求前自动刷新与 token 注入，
 * 否则登录态即将过期时会自触发刷新、或把过期 token 附带到登录请求上，
 * 造成行为偏差甚至递归。此处仅携带 Basic Auth，保持与原 axios 封装一致。
 */
const oauthInstance = createAlova({
  baseURL: import.meta.env.VITE_API_BASE,
  timeout: 300 * 1000,
  statesHook: VueHook,
  cacheFor: null,
  requestAdapter: fetchAdapter(),

  responded: async (response, method) => {
    const { status, statusText } = response

    const errorMessage = (error?: OAuthResponseError | null) =>
      [error?.message, error?.error_description, error?.errorData, statusText].find(
        (value): value is string => typeof value === 'string' && value.trim().length > 0,
      ) ?? `请求失败（HTTP ${status}）`

    if (status < 200 || status >= 400) {
      // 401/403 视为会话失效，触发登出（若已登录）
      if (status === 401 || status === 403) useUserStore().logout()

      const isPasswordLogin =
        method.data instanceof FormData && method.data.get('grant_type') === 'password'
      const data = isPasswordLogin
        ? ((await response.json().catch(() => null)) as OAuthResponseError | null)
        : undefined
      throw new Error(errorMessage(data))
    }

    const data = (await response.json()) as OAuthResponseError

    if (data.error) throw new Error(errorMessage(data))

    return data as unknown
  },
})

/** Basic 认证头（OAuth 客户端凭据） */
const basicAuth = `Basic ${btoa(`${import.meta.env.VITE_API_AUTH_USERNAME}:${import.meta.env.VITE_API_AUTH_PASSWORD}`)}`

/** 登录 - 密码模式 */
export async function token(body: OauthAPI.SysTokenVO) {
  const form = new FormData()
  for (const key in body) {
    const value = body[key as keyof typeof body]
    form.append(key, value)
  }
  return await oauthInstance.Post<OauthAPI.SysToken>('/oauth/token', form, {
    headers: {
      Authorization: basicAuth,
    },
  })
}

export async function refresh(header: OauthAPI.SysRefreshVO) {
  const params = new URLSearchParams()
  for (const key in header) params.append(key, header[key as keyof OauthAPI.SysRefreshVO])
  return await oauthInstance.Post<OauthAPI.SysToken>(
    `/oauth/token?${params.toString()}`,
    undefined,
    {
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        Authorization: basicAuth,
      },
    },
  )
}
