import type { TweakConfigMetaVo, TweakConfigVo } from '@/api/alova/globals'
import type { GSMarkerInfo } from '@/packages/map'

export type ModifierConstructorOptions<T = unknown> = {
  /** 旧内容表头 */
  label: string
  /**
   * 新内容表头
   * @default '修改为'
   */
  replaceLabel?: string
  /**
   * 预览项的高度
   * @default 32
   */
  previewHeight?: number
  /** 字段名 */
  field: keyof GSMarkerInfo
  /** 修改类型 */
  type: string
} & T

interface Strategy<T> {
  label: string
  validate: (meta: TweakConfigMetaVo) => string | undefined
  modify: (data: T, meta: Required<TweakConfigVo>['meta']) => T
  cardComp: () => Promise<Component>
}

export abstract class Modifier<T = unknown> {
  options: Required<ModifierConstructorOptions<T>>

  abstract previewer: Component
  card: Component
  typeLabel: string
  validate: Strategy<GSMarkerInfo>['validate']
  modify: Strategy<GSMarkerInfo>['modify']

  constructor(
    options: ModifierConstructorOptions<T>,
    strategies: Record<string, Strategy<GSMarkerInfo>>,
  ) {
    const { replaceLabel = '修改为', ...rest } = options

    this.options = {
      ...rest,
      replaceLabel,
    } as Required<ModifierConstructorOptions<T>>

    const strategy = strategies[this.options.type]
    if (!strategy) throw new Error(`字段 "${this.options.field}" 未实现策略 "${this.options.type}"`)

    this.card = defineAsyncComponent(strategy.cardComp)
    this.typeLabel = strategy.label
    this.validate = strategy.validate
    this.modify = strategy.modify
  }
}
