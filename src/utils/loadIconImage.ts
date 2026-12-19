/** 图集和预览共用同一套错误说明，地址和异常原文可能带有签名。 */
export const loadIconImage = async (src: string, signal?: AbortSignal) => {
  let reason = '请求失败，请检查网络连接和跨域策略'
  try {
    const response = await fetch(src, { mode: 'cors', signal })
    if (!response.ok) {
      void response.body?.cancel().catch(() => {})
      return { reason: `HTTP ${response.status}` }
    }
    reason = '图片传输中断'
    const blob = await response.blob()
    reason = '图片解码失败'
    return { image: await createImageBitmap(blob), byteLength: blob.size }
  } catch {
    return { reason }
  }
}
