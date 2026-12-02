import { describe, expect, it, vi } from 'vitest'
import { createAppSnapshotSections } from '@/ai/appSnapshot'
import { createAppCommands } from '@/ai/commands/app'
import { createEventLog } from '@/ai/events'
import { createBridge } from '@/ai/registry'
import { createSnapshotBuilder } from '@/ai/snapshot'

const { gitInfo } = vi.hoisted(() => ({ gitInfo: { value: { branch: '', commitHash: '' } } }))

vi.mock('@/app/gitInfo', () => ({ appGitInfo: gitInfo }))

describe('AI 桥接的 Git 信息', () => {
  it('只读桥接后续调用获取最新的分支和短提交哈希', async () => {
    gitInfo.value = { branch: 'dev', commitHash: 'a1b2c3d' }
    const bridgeState = { mode: 'read', modeSource: 'query', installedAt: 1 } as const
    const snapshot = createSnapshotBuilder(
      createAppSnapshotSections({
        ...bridgeState,
        windows: { list: () => [], names: () => [] },
      }),
    )
    const getManifest = vi.fn()
    const getHelp = () => ''
    const { bridge } = createBridge({
      ...bridgeState,
      commands: createAppCommands({ ...bridgeState, getManifest, getHelp, snapshot }),
      eventLog: createEventLog(),
      manifest: getManifest,
      help: getHelp,
      snapshot,
    })

    await expect(bridge.app.info()).resolves.toMatchObject({ app: gitInfo.value })
    await expect(bridge.app.snapshot({ sections: ['app'] })).resolves.toMatchObject({
      app: gitInfo.value,
    })

    gitInfo.value = { branch: 'feature/git-info', commitHash: 'd4e5f6a' }

    await expect(bridge.app.info()).resolves.toMatchObject({ app: gitInfo.value })
    await expect(bridge.app.snapshot({ sections: ['app'] })).resolves.toMatchObject({
      app: gitInfo.value,
    })
  })
})
