import type { MarkerExtraVo, MarkerVo } from './globals'
import { createAlova } from 'alova'
import { createClientTokenAuthentication } from 'alova/client'
import fetchAdapter from 'alova/fetch'
import VueHook from 'alova/vue'
import { useUserStore } from '@/stores'
import { Logger } from '@/utils'
import { Zip } from '@/utils/Zip'
import compiled from '../protobuf/compiled'
import { toNumber, toOptionalNumber } from '../protobuf/toNumber'
import { observeBinaryDownload } from './binaryDownload'
import { createApis, withConfigType } from './createApis'

const logger = new Logger('Alova')

export class ApiResponseError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly business = false,
  ) {
    super(message)
  }
}

const authHeader = (token: string, type = 'bearer') =>
  `${type.replace(/^./, c => c.toUpperCase())} ${token}`

const { onAuthRequired } = createClientTokenAuthentication({
  refreshToken: {
    handler: async () => {
      const { refreshToken } = useUserStore()
      return refreshToken()
    },
    isExpired: () => {
      const { isTokenValid } = useUserStore()
      return !isTokenValid()
    },
  },
})

export const alovaInstance = createAlova({
  baseURL: import.meta.env.VITE_API_BASE,
  timeout: 300 * 1000,
  statesHook: VueHook,
  cacheFor: null,
  requestAdapter: fetchAdapter(),

  beforeRequest: onAuthRequired(method => {
    const { headers } = method.config
    const { auth } = useUserStore()
    const { accessToken, tokenType = 'bearer' } = auth
    // 如果 token 不为空且不存在自定义 token，则为所有请求附加上 token
    if (accessToken && !headers.Authorization) {
      headers.Authorization = authHeader(accessToken, tokenType)
    }
  }),

  responded: async (response, method) => {
    const { status, statusText } = response

    // 验证状态码：只接受 200-399 的状态码
    if (status < 200 || status >= 400) {
      logger.error('Response Error:', { response, method })

      // 处理 401/403 错误，调用 logout
      if (status === 401 || status === 403) {
        const user = useUserStore()
        const { accessToken, tokenType } = user.auth
        if (
          accessToken
          && method.config.headers.Authorization === authHeader(accessToken, tokenType)
        )
          void user.logout()
      }

      // HTTP/2 没有 reason phrase，`statusText` 恒为空串，
      // 直接抛出去会让上层拿到空错误信息，界面只能继续显示上一次的结论
      throw new ApiResponseError(statusText || `请求失败（HTTP ${status}）`, status)
    }

    // 解析响应数据
    const { raw, onBinaryDownload } = method.config.meta ?? {}
    if (raw) {
      return onBinaryDownload ? observeBinaryDownload(response, onBinaryDownload) : response
    }
    const mediaType = response.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase()
    if (mediaType !== 'application/json' && !mediaType?.endsWith('+json')) return response

    const data = await response.json()

    if (data.error)
      throw new ApiResponseError(
        data.message || data.error_description || data.errorData || statusText || '服务端返回错误',
        status,
        true,
      )

    return data as unknown
  },
})

/**
 * 二进制协议中的 64 位整型必须在这里收敛为 number，
 * 否则 `{ low, high, unsigned }` 形态的 Long 实例会顺着数据流污染整条链路
 * （请求参数、Map 索引、IndexedDB 主键）。
 */
export const $$userConfigMap = withConfigType({
  'marker_doc.listMarkersByBinary': {
    meta: { raw: true },
    transform: async res => {
      const buffer = await (res as unknown as Response).arrayBuffer()
      const decompressedData = await Zip.decompress(new Uint8Array(buffer))
      const data = compiled.protobuf.MarkerVoList.decode(decompressedData)
      const markers = data.markers
      const len = markers.length
      const result: MarkerVo[] = Array.from({ length: len })
      for (let i = 0; i < len; i++) {
        const marker = markers[i]
        const createTime = marker.createTime
        const updateTime = marker.updateTime
        const extra = marker.extra
        const itemList = marker.itemList
        const rewrite: MarkerVo = {
          version: toNumber(marker.version),
          id: toNumber(marker.id),
          creatorId: toNumber(marker.creatorId),
          updaterId: toNumber(marker.updaterId),
          markerStamp: marker.markerStamp ?? undefined,
          markerTitle: marker.markerTitle ?? undefined,
          position: marker.position ?? undefined,
          itemList: itemList
            ? itemList.map(item => ({
                itemId: toNumber(item.itemId),
                iconId: toNumber(item.iconId),
                count: item.count ?? undefined,
              }))
            : undefined,
          content: marker.content ?? undefined,
          picture: marker.picture ?? undefined,
          markerCreatorId: toOptionalNumber(marker.markerCreatorId),
          pictureCreatorId: toOptionalNumber(marker.pictureCreatorId),
          videoPath: marker.videoPath ?? undefined,
          refreshTime: toOptionalNumber(marker.refreshTime),
          hiddenFlag: marker.hiddenFlag ?? undefined,
          linkageId: marker.linkageId ?? undefined,
          // 时间字段在 JSON 接口中是字符串，在二进制接口中是毫秒时间戳，
          // 下游统一通过 `new Date()` 消费，这里保持时间戳数值即可
          createTime: toOptionalNumber(createTime) as unknown as MarkerVo['createTime'],
          updateTime: toOptionalNumber(updateTime) as unknown as MarkerVo['updateTime'],
        }
        if (extra) {
          const v16 = extra.v_1_6Island
          const v28 = extra.v_2_8Island
          const underground = extra.underground
          const iconOverride = extra.iconOverride
          if (v16 || v28 || underground || iconOverride) {
            const extra: MarkerExtraVo = {}
            if (v16) extra['1_6_island'] = v16
            if (v28) {
              extra['2_8_island'] = {
                island_name: v28.islandName ?? undefined,
                island_state: v28.islandState ?? undefined,
              }
            }
            if (underground) {
              extra.underground = {
                is_underground: underground.isUnderground ?? false,
                is_global: underground.isGlobal ?? undefined,
                region_levels: underground.regionLevels ?? undefined,
              }
            }
            if (iconOverride)
              extra.iconOverride = {
                id: toNumber(iconOverride.id),
                minZoom: iconOverride.minZoom ?? undefined,
                maxZoom: iconOverride.maxZoom ?? undefined,
              }
            rewrite.extra = extra
          }
        }
        result[i] = rewrite
      }
      return result
    },
  },
  'marker_doc.listMarkerDiffSnapshotByBinary': {
    meta: { raw: true },
    transform: async res => {
      const buffer = await (res as unknown as Response).arrayBuffer()
      const data = compiled.protobuf.MarkerDiffSnapshotVoList.decode(new Uint8Array(buffer))
      const { snapshots } = data
      const len = snapshots.length
      // 快照只用于差异比对，直接摊平成普通对象，避免把 Long 实例带进比对逻辑
      const result = Array.from({ length: len }, (_, i) => {
        const snapshot = snapshots[i]
        return {
          id: toNumber(snapshot.id),
          version: toNumber(snapshot.version),
          linkageId: snapshot.linkageId ?? undefined,
        }
      })
      return { snapshots: result }
    },
  },
})

const Apis = createApis(alovaInstance, $$userConfigMap)

export default Apis
