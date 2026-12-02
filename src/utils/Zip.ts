import type { WorkerInput } from '@/worker/zip.worker'
import { sevenZipWasm } from 'virtual:embedded-assets'
import { cache } from '@/database'
import ZipWorker from '@/worker/zip.worker?worker'
import { createWorkerHelper } from './createWorkerHelper'
import { getDigest } from './getDigest'

const legacyWasmKey = '7zz.wasm'
const wasmCacheKey = `embedded:${sevenZipWasm.id}:${sevenZipWasm.sha256}`
let reloadWasmOnNextFetch = false

const matchesWasm = async (buffer: unknown): Promise<boolean> =>
  buffer instanceof ArrayBuffer
  && buffer.byteLength === sevenZipWasm.byteLength
  && (await getDigest(buffer, 'SHA-256')) === sevenZipWasm.sha256

const persistWasm = (buffer: ArrayBuffer) => {
  // 文件缓存不可用时，已验证的字节仍可直接用于解压。
  void cache.file.put({ name: wasmCacheKey, buffer }).catch(() => undefined)
}

const loadWasmBinary = async (): Promise<ArrayBuffer> => {
  const cachedFile = await cache.file.get(wasmCacheKey).catch(() => undefined)
  if (cachedFile && (await matchesWasm(cachedFile.buffer))) return cachedFile.buffer

  // 旧版键不含版本信息，验证内容后才能写入新键。
  const legacyFile = await cache.file.get(legacyWasmKey).catch(() => undefined)
  if (legacyFile && (await matchesWasm(legacyFile.buffer))) {
    persistWasm(legacyFile.buffer)
    return legacyFile.buffer
  }

  const reload = reloadWasmOnNextFetch
  reloadWasmOnNextFetch = false
  const response = await (reload
    ? fetch(sevenZipWasm.url, { cache: 'reload' })
    : fetch(sevenZipWasm.url))
  if (response.status !== 200 || response.headers.has('Content-Range')) {
    throw new Error(`无法加载完整的 7-Zip WASM（HTTP ${response.status}）`)
  }
  const buffer = await response.arrayBuffer()
  if (!(await matchesWasm(buffer))) {
    // 下次尝试绕过可能存有损坏响应的 HTTP 缓存。
    reloadWasmOnNextFetch = true
    throw new Error('7-Zip WASM 内容校验失败')
  }
  persistWasm(buffer)
  return buffer
}

/** 7-zip 包装类 */
export class Zip {
  static #zipWasmBinary?: Promise<ArrayBuffer>

  static getWasmBinary = (): Promise<ArrayBuffer> => {
    this.#zipWasmBinary ??= loadWasmBinary().catch(error => {
      this.#zipWasmBinary = undefined
      throw error
    })
    return this.#zipWasmBinary
  }

  /** 提前准备二进制字节，由后续压缩和解压调用复用。 */
  static preloadWasm = async (): Promise<void> => {
    await this.getWasmBinary()
  }

  /**
   * 压缩文件
   * @param file 需要被压缩的文件
   */
  static compress = async (file: Uint8Array, name = 'temp') => {
    const wasm = await this.getWasmBinary()

    const copyZipWasm = wasm.slice(0)

    const process = createWorkerHelper<WorkerInput, Uint8Array>(
      new ZipWorker({ name: '压缩线程' }),
      {
        cacheWorker: false,
      },
    )

    const compressedData = await process(
      {
        type: 'compress',
        data: file,
        name,
        wasm: copyZipWasm,
      },
      [file.buffer, copyZipWasm],
    )

    return compressedData
  }

  /**
   * 以 JSON 进行压缩
   */
  static compressFrom = async <T>(data: T, options: CompressFromObjectOptions = {}) => {
    const { name } = options
    const bufferData = new TextEncoder().encode(JSON.stringify(data))
    const compressedData = await this.compress(bufferData, name)
    return compressedData
  }

  /**
   * 解压缩文件
   * @param file 需要被解压的文件
   */
  static decompress = async (file: Uint8Array, name = 'temp') => {
    const wasm = await this.getWasmBinary()

    const copyZipWasm = wasm.slice(0)

    const process = createWorkerHelper<WorkerInput, Uint8Array>(
      new ZipWorker({ name: '解压线程' }),
      {
        cacheWorker: false,
      },
    )

    const decompressedData = await process(
      {
        type: 'decompress',
        data: file,
        name,
        wasm: copyZipWasm,
      },
      [file.buffer, copyZipWasm],
    )

    return decompressedData
  }

  /**
   * 解压后作为 JSON 进行解析
   */
  static decompressAs = async <T>(file: Uint8Array, options: DecompressAsObjectOptions = {}) => {
    const { utfLabel = 'utf-8', name } = options
    const decomcompressedData = await this.decompress(file, name)
    const stringData = new TextDecoder(utfLabel).decode(decomcompressedData.buffer)
    return JSON.parse(stringData) as T
  }
}

export interface CompressFromObjectOptions {
  /** 临时文件的文件名，用于 debug */
  name?: string
}

export interface CompressFromObjectOptions {
  /** 临时文件的文件名，用于 debug */
  name?: string
}

export interface DecompressAsObjectOptions {
  /**
   * 文本的二进制编码
   * @default 'utf-8'
   */
  utfLabel?: string

  /** 临时文件的文件名，用于 debug */
  name?: string
}
