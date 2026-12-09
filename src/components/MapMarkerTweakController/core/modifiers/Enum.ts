import type { ModifierConstructorOptions } from '..'
import { Modifier } from '..'

export interface EnumModifierProps<T> {
  options: {
    label: string
    value: T
  }[]
  optionMap: Map<T, string>
}

export class EnumModifier<T = unknown> extends Modifier<EnumModifierProps<T>> {
  previewer = defineAsyncComponent(() => import('../PreviewImpls/EnumValue.vue'))

  constructor(options: ModifierConstructorOptions<EnumModifierProps<T>>) {
    super(options, {
      update: {
        label: '更新',
        validate: ({ value }) => (options.optionMap.has(value as T) ? undefined : '请选择显示状态'),
        modify: (data, { value }) => ({ ...data, [options.field]: value }),
        cardComp: () => import('../CardImpls/EnumUpdate.vue'),
      },
    })
  }
}
