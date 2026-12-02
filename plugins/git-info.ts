import type { Plugin } from 'vite'
import { simpleGit } from 'simple-git'

const virtualId = 'virtual:git-info'
const resolvedVirtualId = `\0${virtualId}`
const pollInterval = 1000

const createGitInfoReader = (root: string) => {
  const git = simpleGit(root)
  return async () => {
    const ref = await git.revparse(['--symbolic-full-name', 'HEAD'])
    // 按解析出的引用读取哈希，避免切换分支时把新分支的哈希配给旧分支。
    const commitHash = await git.revparse(['--short', ref])
    return { branch: ref.replace(/^refs\/heads\//, ''), commitHash }
  }
}

export const gitInfo = (): Plugin => {
  let snapshot: { branch: string; commitHash: string }
  let stopPolling: (() => void) | undefined

  return {
    name: 'git-info',
    async configResolved({ command, root }) {
      if (command === 'build') snapshot = await createGitInfoReader(root)()
    },
    resolveId(id) {
      if (id === virtualId) return resolvedVirtualId
    },
    load(id) {
      if (id === resolvedVirtualId) return `export const gitInfo = ${JSON.stringify(snapshot)}`
    },
    async configureServer({ config, environments }) {
      const read = createGitInfoReader(config.root)
      snapshot = await read()

      const client = environments.client
      let timer: ReturnType<typeof setTimeout> | undefined
      const refresh = async () => {
        try {
          const next = await read()
          if (
            !timer
            || (next.branch === snapshot.branch && next.commitHash === snapshot.commitHash)
          )
            return

          snapshot = next
          const module = client.moduleGraph.getModuleById(resolvedVirtualId)
          if (!module) return
          if (config.server.hmr === false) client.moduleGraph.invalidateModule(module)
          else await client.reloadModule(module)
        } catch (error) {
          if (timer) config.logger.warnOnce(`[git-info] 读取或更新 Git 信息失败：${error}`)
        } finally {
          if (timer) timer = setTimeout(refresh, pollInterval)
        }
      }

      timer = setTimeout(refresh, pollInterval)
      stopPolling = () => {
        clearTimeout(timer)
        timer = undefined
      }
    },
    closeServer() {
      stopPolling?.()
    },
  }
}
