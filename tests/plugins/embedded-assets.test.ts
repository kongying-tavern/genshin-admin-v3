import type { AddressInfo } from 'node:net'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, createServer, preview } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { appVersion } from '../../plugins/app-version'
import { embeddedAssets } from '../../plugins/embedded-assets'

describe('内嵌 WASM 的构建和预览', () => {
  let root: string
  const assetDirectory = 'embedded/7zip'

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'embedded-assets-'))
    await writeFile(join(root, 'index.html'), '<script type="module" src="/app.js"></script>')
    await writeFile(
      join(root, 'decode.worker.js'),
      `
      import SevenZip from 'sevenzip-library'
      self.onmessage = async () => { self.postMessage(Boolean(await SevenZip())) }
    `,
    )
  })

  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true })
  })

  const buildApp = async (buildId: string, base: string) => {
    const outDir = join(root, buildId)
    await writeFile(
      join(root, 'app.js'),
      `
      import { sevenZipWasm } from 'virtual:embedded-assets'
      import DecodeWorker from './decode.worker.js?worker'
      globalThis.app = { wasm: sevenZipWasm, worker: DecodeWorker, label: '${buildId}' }
    `,
    )
    await build({
      root,
      base,
      configFile: false,
      logLevel: 'silent',
      plugins: [embeddedAssets(), appVersion('1.0.0', buildId)],
      resolve: {
        alias: { 'sevenzip-library': createRequire(import.meta.url).resolve('7z-wasm/7zz.es6.js') },
      },
      build: { outDir, minify: false },
    })
    const assetNames = await readdir(join(outDir, assetDirectory))
    expect(assetNames).toHaveLength(1)
    const assetPath = `${assetDirectory}/${assetNames[0]}`
    const source = await readFile(join(outDir, assetPath))
    const sha256 = createHash('sha256').update(source).digest('hex')
    expect(assetNames[0]).toBe(`7zz.${sha256}.wasm`)

    // Worker 的回退 URL 也引用这份文件，构建产物中只应有一份 WASM。
    const outputFiles = await readdir(outDir, { recursive: true })
    expect(outputFiles.filter(file => file.endsWith('.wasm'))).toHaveLength(1)

    const scripts = await readdir(join(outDir, 'assets'))
    const scriptName = scripts.find(name => name.startsWith('index-'))
    const workerName = scripts.find(name => name.startsWith('decode.worker-'))
    expect(scriptName).toBeDefined()
    expect(workerName).toBeDefined()
    const code = await readFile(join(outDir, 'assets', scriptName!), 'utf8')
    const worker = await readFile(join(outDir, 'assets', workerName!), 'utf8')
    expect(worker).toContain(assetPath)
    expect(code).toContain(sha256)
    expect(code).toMatch(new RegExp(`\\bbyteLength["']?\\s*:\\s*${source.byteLength}\\b`))
    expect(JSON.parse(await readFile(join(outDir, 'version.json'), 'utf8'))).toEqual({
      version: '1.0.0',
      buildId,
    })
    return { outDir, assetPath, sha256, scriptName, code }
  }

  it('无关 JS 改动后复用同一 WASM 地址，并在子路径提供不可变响应', async () => {
    const base = '/map/'
    const first = await buildApp('first', base)
    const second = await buildApp('second', base)
    expect(second.scriptName).not.toBe(first.scriptName)
    expect(second.assetPath).toBe(first.assetPath)
    expect(second.code).toContain(`${base}${first.assetPath}`)

    const server = await preview({
      root,
      base,
      configFile: false,
      logLevel: 'silent',
      plugins: [embeddedAssets()],
      build: { outDir: second.outDir },
      preview: { host: '127.0.0.1', port: 0 },
    })
    try {
      const origin = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`
      const response = await fetch(`${origin}${base}${first.assetPath}`)
      expect(response.status).toBe(200)
      expect(response.headers.get('Content-Type')).toBe('application/wasm')
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
      const digest = createHash('sha256')
        .update(new Uint8Array(await response.arrayBuffer()))
        .digest('hex')
      expect(digest).toBe(first.sha256)

      const missing = `${origin}${base}${assetDirectory}/7zz.${'0'.repeat(64)}.wasm`
      expect((await fetch(missing, { headers: { Accept: 'text/html' } })).status).toBe(404)
    } finally {
      await server.close()
    }
  })

  it('相对 base 从构建后的脚本地址解析 WASM', async () => {
    const { code, assetPath } = await buildApp('relative', './')
    expect(code).toContain(`../${assetPath}`)
    expect(code).toContain('import.meta.url')
  })

  it('开发服务器虚拟模块和实际响应使用同一子路径与摘要', async () => {
    const base = '/dev-map/'
    const server = await createServer({
      root,
      base,
      configFile: false,
      logLevel: 'silent',
      plugins: [embeddedAssets()],
      server: { host: '127.0.0.1', port: 0, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    try {
      await server.listen()
      const origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`
      const module = await fetch(`${origin}${base}@id/__x00__virtual:embedded-assets`)
      expect(module.status).toBe(200)
      const code = await module.text()
      const sha256 = code.match(/7zz\.([\da-f]{64})\.wasm/)?.[1]
      expect(sha256).toHaveLength(64)
      const response = await fetch(`${origin}${base}${assetDirectory}/7zz.${sha256}.wasm`)
      expect(response.status).toBe(200)
      const digest = createHash('sha256')
        .update(new Uint8Array(await response.arrayBuffer()))
        .digest('hex')
      expect(digest).toBe(sha256)
    } finally {
      await server.close()
    }
  })
})
