import { isCacheableResponse } from '@/worker/service/utils/static-resource-policy'

/** 只向监控面板暴露分类信息，响应和异常中可能包含临时签名。 */
export class OverlayLoadError extends Error {
  constructor(
    message: string,
    readonly retryable = true,
  ) {
    super(message)
  }
}

export const overlayAddress = (url: string) => {
  try {
    if (!url.trim()) return
    const address = new URL(url, document.baseURI)
    if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password)
      return
    return address
  } catch {
    return
  }
}

export const downloadOverlay = async (url: string, signal: AbortSignal) => {
  // 每次都从配置地址获取新的重定向。no-store 让现有静态资源 SW 直通。
  const response = await fetch(url, {
    cache: 'no-store',
    mode: 'cors',
    credentials: 'omit',
    signal,
  })
  const rejectResponse = (message: string, retryable: boolean): never => {
    void response.body?.cancel().catch(() => {})
    throw new OverlayLoadError(message, retryable)
  }
  if (response.status !== 200) {
    const status = response.status
    const transient = status >= 500 || [408, 425, 429].includes(status)
    rejectResponse(`HTTP ${status}`, transient)
  }
  if (response.headers.has('Content-Range')) rejectResponse('图片内容不完整', true)
  const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
  if (type && !type.startsWith('image/') && type !== 'application/octet-stream')
    rejectResponse('响应不是图片', false)

  // 200 只代表拿到响应头。必须等正文读完，断流才会进入同一轮重试。
  let blob: Blob
  try {
    blob = await response.blob()
  } catch {
    throw new OverlayLoadError('图片传输中断')
  }
  if (!blob.size) throw new OverlayLoadError('图片内容为空')
  const cacheable =
    isCacheableResponse(response, 'overlays')
    && !/\b(?:no-cache|must-revalidate)\b/i.test(response.headers.get('Cache-Control') ?? '')
  return { blob, cacheable }
}

/** 只有可见图片会长期持有对象 URL，解码失败或取消时立即归还。 */
export const decodeOverlay = async (blob: Blob, signal: AbortSignal) => {
  signal.throwIfAborted()
  const image = new Image()
  const url = URL.createObjectURL(blob)
  const cancel = () => image.removeAttribute('src')
  signal.addEventListener('abort', cancel, { once: true })
  try {
    image.src = url
    await image.decode()
    signal.throwIfAborted()
    if (!image.naturalWidth || !image.naturalHeight) throw new Error()
    return image
  } catch {
    URL.revokeObjectURL(url)
    throw new OverlayLoadError('图片解码失败')
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}
