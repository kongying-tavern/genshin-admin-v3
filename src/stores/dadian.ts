import { ElMessage } from 'element-plus'
import { acceptHMRUpdate, defineStore } from 'pinia'
import { getSystemConfig } from '@/api/config'
import { validateDadianJSON } from '@/configs'
import { cache } from '@/database'
import { Zip } from '@/utils'
import { useAccessStore } from './access'
import { getTileResourceManifest, resolveSystemConfigTiles } from './systemConfigTiles'
import { useUserStore } from './user'

const getDigest = async (data: ArrayBuffer) => {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return [...new Uint8Array(hash)].map(num => num.toString(16).padStart(2, '0')).join('')
}

const quoteCssString = (value: string) =>
  `"${value.replace(/["\\\n\r\f]/g, char => `\\${char.charCodeAt(0).toString(16)} `)}"`

/** 订阅的打点配置 */
export const useDadianStore = defineStore('system-config', () => {
  const userStore = useUserStore()
  const accessStore = useAccessStore()

  const data = shallowRef<{ json: DTO.DadianJSON; hash: string }>({ json: {}, hash: '' })
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const loading = computed(() => status.value === 'loading')
  let revision = 0

  const update = async () => {
    const requestRevision = ++revision
    status.value = 'loading'

    try {
      const archive = await getSystemConfig()
      if (requestRevision !== revision) return
      // 解压会把归档缓冲区移交给 Worker，先对原始字节计算摘要。
      const hash = await getDigest(archive)
      if (requestRevision !== revision) return
      const json = await Zip.decompressAs<DTO.DadianJSON>(new Uint8Array(archive), {
        name: 'system-config',
      })
      if (requestRevision !== revision) return

      await cache.transaction('rw', cache.systemConfig, async () => {
        await cache.systemConfig.clear()
        await cache.systemConfig.put({ digest: hash, json })
      })
      if (requestRevision !== revision) return
      data.value = { json, hash }
      status.value = 'ready'
      return data.value
    } catch {
      // 订阅恢复失败时保留当前可用的配置。
      if (requestRevision === revision) status.value = 'error'
    }
  }

  watch(
    [
      () => (userStore.isLogin ? userStore.info?.id : undefined),
      () => (userStore.isLogin ? userStore.info?.roleId : undefined),
    ],
    () => {
      if (status.value === 'idle') return
      // 登录态、账号或角色变化后，上一会话的订阅或本地导入不再适用。
      data.value = { json: {}, hash: '' }
      void update()
    },
    { flush: 'sync' },
  )

  const raw = computed(() => data.value.json)

  const tileVersions = computed(() => ({
    formal: raw.value.tiles?.['提瓦特-base0']?.code,
    beta: accessStore.hasBeta ? raw.value.tilesBeta?.['提瓦特-base0']?.code : undefined,
  }))
  const hasBetaTiles = computed(
    () => accessStore.hasBeta && Object.keys(raw.value.tilesBeta ?? {}).length > 0,
  )
  const formalTileConfigs = computed(() => resolveSystemConfigTiles(raw.value, false))
  const resolvedTileConfigs = computed(() =>
    hasBetaTiles.value ? resolveSystemConfigTiles(raw.value, true) : formalTileConfigs.value,
  )
  const formalTileResourceManifest = computed(() =>
    getTileResourceManifest(formalTileConfigs.value),
  )
  const tileResourceManifest = computed(() =>
    hasBetaTiles.value
      ? getTileResourceManifest(resolvedTileConfigs.value)
      : formalTileResourceManifest.value,
  )
  const tileCacheVersion = computed(() => {
    // 兼容原发布流程在同路径换图时更新 base0；独立底图可以没有这个标识。
    const formalDigest = formalTileResourceManifest.value.digest
    const formal = [formalDigest, tileVersions.value.formal?.trim() || null]
    if (!hasBetaTiles.value) {
      return formalDigest && JSON.stringify(['resources-v1', formal])
    }
    // 私有瓦片也可能取自正式图源，两份清单均参与换版。
    const betaDigest = tileResourceManifest.value.digest
    const beta = [betaDigest, tileVersions.value.beta?.trim() || null]
    return betaDigest && JSON.stringify(['resources-v1', formal, beta])
  })

  const meta = computed(() => {
    const formal = tileVersions.value.formal ?? '-NA-'
    const beta = tileVersions.value.beta ?? '-NA-'
    return {
      digest: data.value.hash,
      version: accessStore.hasBeta ? `${formal} / ${beta}` : formal,
    }
  })

  const loadDadianJSON = async () => {
    const requestRevision = revision
    try {
      const [fileHandle] = await window
        .showOpenFilePicker()
        .catch(() => [] as FileSystemFileHandle[])
      if (!fileHandle || requestRevision !== revision) return
      const file = await fileHandle.getFile()
      if (file.type !== 'application/json' || requestRevision !== revision) return
      const [hash, text] = await Promise.all([file.arrayBuffer().then(getDigest), file.text()])
      if (requestRevision !== revision) return

      const json: DTO.DadianJSON = JSON.parse(text)
      const { valid, errors } = validateDadianJSON(json)
      if (!valid) throw new Error(errors ? errors[0]?.message : 'unknown')

      // 本地配置生效后，忽略仍在加载的上一份订阅。
      revision++
      data.value = { json, hash }
      status.value = 'ready'
      ElMessage.success('加载成功')
    } catch (err) {
      if (requestRevision === revision) {
        ElMessage.error(`无法加载此配置：${err instanceof Error ? err.message : err}`)
      }
    }
  }

  let initialLoad: Promise<void> | undefined
  const init = () => {
    if (status.value === 'idle') initialLoad = update().then(() => undefined)
    return initialLoad
  }

  const fontResources = computed(() => raw.value.editor?.fontResources ?? {})
  const loadedFontFamilies = reactive(new Map<string, string>())
  const fontFaces = new Map<string, { url: string; face: FontFace }>()
  let fontRevision = 0

  const removeFont = (family: string, face: FontFace) => {
    fontFaces.delete(family)
    loadedFontFamilies.delete(family)
    document.fonts.delete(face)
  }

  const loadFont = async (family: string, url: string) => {
    // 注册时使用原始名称，写入 CSS 字体列表时再加引号。
    const face = new FontFace(family, `url(${quoteCssString(url)})`)
    fontFaces.set(family, { url, face })
    try {
      await face.load()
    } catch {
      if (fontFaces.get(family)?.face === face) fontFaces.delete(family)
      return
    }
    if (fontFaces.get(family)?.face !== face) return
    document.fonts.add(face)
    // deck.gl 按字体字符串缓存字形纹理，同名字体换址后需要重新绘制字形。
    loadedFontFamilies.set(family, `${quoteCssString(family)} /* ${++fontRevision} */`)
  }

  watch(fontResources, resources => {
    for (const [family, { url, face }] of fontFaces) {
      if (!Object.hasOwn(resources, family) || resources[family].url !== url) {
        removeFont(family, face)
      }
    }
    for (const [family, { url }] of Object.entries(resources)) {
      if (family && !fontFaces.has(family)) void loadFont(family, url)
    }
  })

  onScopeDispose(() => {
    for (const [family, { face }] of fontFaces) removeFont(family, face)
  })

  // 名片
  const nameCardList = computed(() => {
    return raw.value.application?.nameCard ?? []
  })

  const nameCardMap = computed(() =>
    nameCardList.value.reduce((map, nameCard) => {
      if (nameCard.label) map.set(nameCard.label, nameCard)
      return map
    }, new Map<string, DTO.NameCardOption>()),
  )

  return {
    raw,
    tileVersions,
    hasBetaTiles,
    resolvedTileConfigs,
    formalTileResourceManifest,
    tileResourceManifest,
    tileCacheVersion,
    meta,
    nameCardList,
    nameCardMap,
    init,
    loadDadianJSON,
    update,
    status,
    loading,
    fontResources,
    loadedFontFamilies,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useDadianStore, import.meta.hot))
}
