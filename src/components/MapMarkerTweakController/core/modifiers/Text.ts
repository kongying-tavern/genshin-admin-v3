import type { ModifierConstructorOptions } from '..'
import type { TweakConfigMetaVo } from '@/api/alova/globals'
import { Modifier } from '..'

export interface TextModifierProps {
  matchMultiline?: boolean
  replaceMultiline?: boolean
}

const requireText = ({ value }: TweakConfigMetaVo) =>
  typeof value === 'string' && value !== '' ? undefined : '请输入文本'

const requireMatch = ({ test }: TweakConfigMetaVo) => (test ? undefined : '请输入要移除的文本')

const requireSearch = ({ test }: TweakConfigMetaVo) =>
  test?.trim() ? undefined : '请输入要查找的内容'

export class TextModifier extends Modifier<TextModifierProps> {
  previewer = defineAsyncComponent(() => import('../PreviewImpls/CommonText.vue'))

  constructor(options: ModifierConstructorOptions<TextModifierProps>) {
    super(options, {
      update: {
        label: '文本更新',
        validate: ({ value }: { value?: unknown }) => {
          if (options.field === 'content' && value === '') return
          if (typeof value !== 'string' || !value.trim()) return '请输入非空文本'
        },
        modify: (data, { value = '' }) => {
          const { field } = this.options
          return { ...data, [field]: value }
        },
        cardComp: () => import('../CardImpls/TextUpdate.vue'),
      },

      replace: {
        label: '文本替换',
        validate: requireSearch,
        modify: (data, { test = '', replace = '' }) => {
          if (!test) return data
          const { field } = this.options
          return { ...data, [field]: `${data[field]}`.replaceAll(test, replace) }
        },
        cardComp: () => import('../CardImpls/TextReplace.vue'),
      },

      replaceRegex: {
        label: '正则替换',
        validate: meta => {
          const required = requireSearch(meta)
          if (required) return required
          try {
            new RegExp(meta.test!, 'g')
          } catch {
            return '正则表达式无效'
          }
        },
        modify: (data, { test = '', replace = '' }) => {
          if (!test) return data
          const { field } = this.options
          return { ...data, [field]: `${data[field]}`.replaceAll(new RegExp(test, 'g'), replace) }
        },
        cardComp: () => import('../CardImpls/TextReplace.vue'),
      },

      prepend: {
        label: '在开头插入',
        validate: requireText,
        modify: (data, { value = '' }) => {
          const { field } = this.options
          return { ...data, [field]: `${value}${data[field]}` }
        },
        cardComp: () => import('../CardImpls/TextUpdate.vue'),
      },

      append: {
        label: '在结尾插入',
        validate: requireText,
        modify: (data, { value = '' }) => {
          const { field } = this.options
          return { ...data, [field]: `${data[field]}${value}` }
        },
        cardComp: () => import('../CardImpls/TextUpdate.vue'),
      },

      trimLeft: {
        label: '去除开头空白字符',
        validate: () => undefined,
        modify: data => {
          const { field } = this.options
          return { ...data, [field]: `${data[field]}`.trimStart() }
        },
        cardComp: () => import('../CardImpls/StaticAction.vue'),
      },

      trimRight: {
        label: '去除结尾空白字符',
        validate: () => undefined,
        modify: data => {
          const { field } = this.options
          return { ...data, [field]: `${data[field]}`.trimEnd() }
        },
        cardComp: () => import('../CardImpls/StaticAction.vue'),
      },

      removeLeft: {
        label: '从开头移除文本',
        validate: requireMatch,
        modify: (data, { test = '' }) => {
          const { field } = this.options
          const text = data[field]
          if (!test || typeof text !== 'string' || !text.startsWith(test)) return data
          return { ...data, [field]: text.slice(test.length) }
        },
        cardComp: () => import('../CardImpls/TextMatch.vue'),
      },

      removeRight: {
        label: '从结尾移除文本',
        validate: requireMatch,
        modify: (data, { test = '' }) => {
          const { field } = this.options
          const text = data[field]
          if (!test || typeof text !== 'string' || !text.endsWith(test)) return data
          return { ...data, [field]: text.slice(0, -test.length) }
        },
        cardComp: () => import('../CardImpls/TextMatch.vue'),
      },
    })
  }
}
