import type { AddressInfo } from 'node:net'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, createServer } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gitInfo } from '../../plugins/git-info.ts'

describe('Git 信息虚拟模块', () => {
  const moduleUrl = '/@id/__x00__virtual:git-info'
  let directory: string
  let root: string

  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  const head = () => git('rev-parse', '--short', 'HEAD')
  const commit = (message: string) => git('commit', '--quiet', '--allow-empty', '-m', message)

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'vite-git-info-'))
    root = join(directory, 'repo')
    await mkdir(root)
    git('init', '--quiet', '--template=', '--initial-branch=main')
    git('config', 'user.name', 'Git Info Test')
    git('config', 'user.email', 'git-info@example.test')
    git('config', 'commit.gpgSign', 'false')
    git('config', 'core.hooksPath', '.git/hooks')
    await writeFile(join(root, 'index.html'), '<script type="module" src="/app.js"></script>')
    await writeFile(
      join(root, 'app.js'),
      `
      import { gitInfo } from 'virtual:git-info'
      globalThis.appGitInfo = gitInfo
      if (import.meta.hot) import.meta.hot.accept('virtual:git-info', () => {})
      `,
    )
    git('add', 'index.html', 'app.js')
    commit('Initial commit')
  })

  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true })
  })

  it('在链接工作树中提交、切分支与游离 HEAD 均使虚拟模块热更新', async () => {
    const worktree = join(directory, 'worktree')
    git('worktree', 'add', '--quiet', '-b', 'dev-main', worktree)
    root = worktree
    const server = await createServer({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [gitInfo()],
      server: { host: '127.0.0.1', port: 0, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    try {
      await server.listen()
      const origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`
      const send = vi.spyOn(server.environments.client.hot, 'send')
      const loadGitInfo = async () => {
        const response = await fetch(`${origin}${moduleUrl}`)
        expect(response.status).toBe(200)
        return response.text()
      }
      const expectUpdate = async () => {
        await vi.waitFor(
          () =>
            expect(send).toHaveBeenCalledWith({
              type: 'update',
              updates: [
                expect.objectContaining({ path: '/app.js', acceptedPath: '\0virtual:git-info' }),
              ],
            }),
          { timeout: 3000 },
        )
        expect(send).toHaveBeenCalledTimes(1)
        send.mockClear()
      }

      await server.transformRequest('/app.js')
      const initialHash = head()
      const initial = await loadGitInfo()
      expect(initial).toContain('dev-main')
      expect(initial).toContain(initialHash)

      commit('Change commit on main')
      const nextHash = head()
      await expectUpdate()
      expect(await loadGitInfo()).toContain(nextHash)

      git('switch', '--quiet', '--create', 'same-commit')
      await expectUpdate()
      const switched = await loadGitInfo()
      expect(switched).toContain('same-commit')
      expect(switched).toContain(nextHash)

      git('switch', '--quiet', '--detach')
      await expectUpdate()
      const detached = await loadGitInfo()
      expect(detached).toContain('"HEAD"')
      expect(detached).toContain(nextHash)
    } finally {
      await server.close()
    }
  }, 11000)

  it('构建产物记录构建时的分支和提交', async () => {
    const initialHash = head()
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [gitInfo()],
      build: { rolldownOptions: { output: { entryFileNames: 'app.js' } } },
    })

    git('switch', '--quiet', '--create', 'after-build')
    commit('Change after build')
    const code = await readFile(join(root, 'dist/app.js'), 'utf8')
    expect(code).toContain('main')
    expect(code).toContain(initialHash)
    expect(code).not.toContain('after-build')
    expect(code).not.toContain(head())
  })
})
