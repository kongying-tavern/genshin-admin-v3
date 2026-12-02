import type { Connect, Plugin, ResolvedConfig } from 'vite'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { posix, resolve } from 'node:path'

const virtualId = 'virtual:embedded-assets'
const resolvedVirtualId = `\0${virtualId}`
const wasmFile = createRequire(import.meta.url).resolve('7z-wasm/7zz.wasm')
const assetDirectory = 'embedded/7zip/'
const wasmMime = 'application/wasm'

const wasmDigest = (source: Uint8Array | string) =>
  createHash('sha256').update(source).digest('hex')
const wasmFileName = (sha256: string) => `${assetDirectory}7zz.${sha256}.wasm`

const readWasm = async () => {
  const source = await readFile(wasmFile)
  const sha256 = wasmDigest(source)
  const fileName = wasmFileName(sha256)
  return { source, sha256, fileName }
}

const serveWasm = (
  base: string,
  getSource: (fileName: string) => Promise<Uint8Array | undefined>,
): Connect.NextHandleFunction => {
  const prefix = `${base}${assetDirectory}`
  return async (req, res, next) => {
    const pathname = req.url?.split('?', 1)[0]
    if (!pathname?.startsWith(prefix)) return next()

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }

    try {
      const name = pathname.slice(prefix.length)
      const source = /^7zz\.[\da-f]{64}\.wasm$/.test(name)
        ? await getSource(`${assetDirectory}${name}`)
        : undefined
      if (!source) {
        res.writeHead(404, { 'Cache-Control': 'no-store' }).end()
        return
      }
      res
        .writeHead(200, {
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Content-Length': source.byteLength,
          'Content-Type': wasmMime,
        })
        .end(req.method === 'HEAD' ? undefined : source)
    } catch (error) {
      next(error)
    }
  }
}

export const embeddedAssets = (): Plugin => {
  let config: ResolvedConfig
  let devWasm: ReturnType<typeof readWasm> | undefined
  const getDevWasm = () => (devWasm ??= readWasm())

  return {
    name: 'embedded-assets',
    config() {
      return {
        worker: {
          rolldownOptions: {
            output: {
              assetFileNames(asset) {
                // 7z-wasm 自带的 Worker 回退 URL 与主线程资源指向同一个文件。
                if (asset.originalFileNames.some(name => resolve(config.root, name) === wasmFile)) {
                  return wasmFileName(wasmDigest(asset.source))
                }
                return posix.join(config.build.assetsDir, '[name]-[hash].[ext]')
              },
            },
          },
        },
      }
    },
    configResolved(resolved) {
      config = resolved
    },
    resolveId(id) {
      if (id === virtualId) return resolvedVirtualId
    },
    async load(id) {
      if (id !== resolvedVirtualId) return

      const isBuild = config.command === 'build'
      const { source, sha256, fileName } = await (isBuild ? readWasm() : getDevWasm())
      const descriptor = { id: 'sevenzip', sha256, byteLength: source.byteLength, mime: wasmMime }
      let url = JSON.stringify(`${config.base}${fileName}`)
      if (isBuild) {
        this.addWatchFile(wasmFile)
        const referenceId = this.emitFile({ type: 'asset', fileName, source })
        // 让 Vite 根据产物所在目录解析 URL，兼容相对 base 和子路径部署。
        url = `import.meta.ROLLDOWN_FILE_URL_${referenceId}`
      }
      return `export const sevenZipWasm = { ...${JSON.stringify(descriptor)}, url: ${url} }`
    },
    configureServer(server) {
      server.middlewares.use(
        serveWasm(config.base, async fileName => {
          const wasm = await getDevWasm()
          if (fileName === wasm.fileName) return wasm.source
        }),
      )
    },
    configurePreviewServer(server) {
      const outDir = resolve(config.root, config.environments.client.build.outDir)
      server.middlewares.use(
        serveWasm(config.base, async fileName => {
          // 预览读取已构建的文件，允许依赖更新后继续预览旧版构建。
          try {
            return await readFile(resolve(outDir, fileName))
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          }
        }),
      )
    },
  }
}
