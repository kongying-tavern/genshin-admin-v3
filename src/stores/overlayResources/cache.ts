import { Dexie } from 'dexie'
import { md5 } from 'js-md5'

/** 只用配置里的地址计算标识，重定向后的临时签名地址不参与缓存。 */
export function overlayResourceKey(source: string): string {
  try {
    const url = new URL(source, globalThis.document?.baseURI)
    url.hash = ''
    // 逐段解码一次再统一编码，保留 %2F 和目录分隔符的区别，不改写查询串。
    url.pathname = url.pathname
      .split('/')
      .map(segment => encodeURIComponent(decodeURIComponent(segment)))
      .join('/')
    return md5(url.href)
  } catch {
    // 单条错误配置或不完整的转义序列不能阻止其余叠层建立索引。
    return md5(source)
  }
}

export interface OverlayCacheMeta {
  size: number
  storedAt: number
}

export interface OverlayCache {
  list(): Promise<Map<string, OverlayCacheMeta>>
  read(key: string): Promise<Blob | undefined>
  write(key: string, blob: Blob, storedAt: number): Promise<void>
  remove(key: string): Promise<void>
  clear(): Promise<void>
}

interface OverlayCacheRecord extends OverlayCacheMeta {
  scope: string
  key: string
  blob: Blob
}

const db = new Dexie('OverlayResources')
const primaryKey = '[scope+key]'
const metadataIndex = '[scope+key+size+storedAt]'
db.version(1).stores({ images: `${primaryKey}, ${metadataIndex}` })
const images = db.table<OverlayCacheRecord, [string, string]>('images')

/** 图片与元信息写在同一行。管理页只读取复合索引键，不加载图片正文。 */
export function openOverlayCache(scope: string): OverlayCache {
  const scoped = (index: string) =>
    images.where(index).between([scope, Dexie.minKey], [scope, Dexie.maxKey])

  return {
    async list() {
      const entries = new Map<string, OverlayCacheMeta>()
      await scoped(metadataIndex).eachKey(index => {
        const [, key, size, storedAt] = index as [string, string, number, number]
        entries.set(key, { size, storedAt })
      })
      return entries
    },
    async read(key) {
      return (await images.get([scope, key]))?.blob
    },
    async write(key, blob, storedAt) {
      await images.put({ scope, key, blob, size: blob.size, storedAt })
    },
    async remove(key) {
      await images.delete([scope, key])
    },
    async clear() {
      await scoped(primaryKey).delete()
    },
  }
}
