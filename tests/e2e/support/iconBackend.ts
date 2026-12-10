import type { Page, Route } from '@playwright/test'
import type { IconSearchVo, IconVo } from '@/api/alova/globals'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'

const API_PREFIX = '/__e2e_api'
const IMAGE_PREFIX = '/__e2e_assets/'
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex')

interface UploadedImage {
  filePath: string
  url: string
  bytes: Buffer
}

type SavedIcon = IconVo & { id: number; version: number }

const respond = (route: Route, data: unknown) =>
  route.fulfill({ contentType: 'application/json', json: { data } })

const reject = (route: Route, message: string, status = 400) =>
  route.fulfill({ status, contentType: 'application/json', json: { message } })

/** 在单个浏览器上下文中保存上传的字节和图标记录，页面刷新后仍可回读。 */
export const mockIconBackend = async (page: Page) => {
  const uploads: UploadedImage[] = []
  const icons = new Map<number, SavedIcon>()
  const context = page.context()

  await context.route(
    url => url.pathname.startsWith(IMAGE_PREFIX),
    route => {
      const { pathname } = new URL(route.request().url())
      const image = uploads.find(({ filePath }) => filePath === pathname.slice(IMAGE_PREFIX.length))
      if (!image) return route.fulfill({ status: 404 })
      return route.fulfill({ contentType: 'image/png', body: image.bytes })
    },
  )

  await context.route(
    url => url.pathname.startsWith(`${API_PREFIX}/`),
    async route => {
      const request = route.request()
      const url = new URL(request.url())
      const endpoint = `${request.method()} ${url.pathname.slice(API_PREFIX.length)}`

      switch (endpoint) {
        case 'GET /api/res/get': {
          const filePath = url.searchParams.get('filePath')
          const image = uploads.find(image => image.filePath === filePath)
          return respond(route, image ? { filePath, fileUrl: image.url } : null)
        }
        case 'PUT /api/res/upload/image': {
          const postData = request.postDataBuffer()
          const contentType = request.headers()['content-type']
          if (!postData || !contentType?.startsWith('multipart/form-data;')) {
            return reject(route, '图片上传需使用 multipart/form-data')
          }
          const form = await new Response(Uint8Array.from(postData), {
            headers: { 'content-type': contentType },
          }).formData()
          const file = form.get('file')
          const filePath = form.get('filePath')
          if (
            !(file instanceof File)
            || file.type !== 'image/png'
            || typeof filePath !== 'string'
          ) {
            return reject(route, '缺少 PNG 文件或文件路径')
          }
          const bytes = Buffer.from(await file.arrayBuffer())
          if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
            return reject(route, '上传内容缺少 PNG 签名')
          }
          const fileName = `${createHash('sha256').update(bytes).digest('hex')}.png`
          const pathName = /^\d{4}-\d{2}-\d{2}\/([^/]+)$/.exec(filePath)?.[1]
          if (file.name !== fileName || pathName !== fileName) {
            return reject(route, '上传路径与 PNG 内容摘要不一致')
          }
          const fileUrl = new URL(`${IMAGE_PREFIX}${filePath}`, url).href
          uploads.push({ filePath, url: fileUrl, bytes })
          return respond(route, { filePath, fileUrl })
        }
        case 'PUT /api/icon/add': {
          const icon = request.postDataJSON() as IconVo
          const id = icons.size + 1
          icons.set(id, { ...icon, id, version: 1 })
          return respond(route, id)
        }
        case 'POST /api/icon/update': {
          const icon = request.postDataJSON() as IconVo
          const { id, version } = icon
          const existing = id === undefined ? undefined : icons.get(id)
          if (!existing || existing.version !== version) {
            return reject(route, '图标不存在或版本已更新')
          }
          icons.set(existing.id, {
            ...existing,
            ...icon,
            id: existing.id,
            version: existing.version + 1,
          })
          return respond(route, true)
        }
        case 'POST /api/icon/get/list': {
          const { iconIdList, current = 1, size = 500 } = request.postDataJSON() as IconSearchVo
          const matches = [...icons.values()].filter(
            ({ id }) => !iconIdList || iconIdList.includes(id),
          )
          const start = (current - 1) * size
          return respond(route, {
            record: matches.slice(start, start + size),
            total: matches.length,
          })
        }
        case 'POST /api/icon_type/get/list':
          return respond(route, { record: [], total: 0 })
        default:
          return reject(route, `测试后端未实现 ${endpoint}`, 404)
      }
    },
  )

  return { uploads }
}
