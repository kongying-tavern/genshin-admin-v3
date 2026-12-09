import type { TweakConfigMetaVo } from '@/api/alova/globals'
import type { GSMarkerInfo } from '@/packages/map'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, ref } from 'vue'
import ModifierCard from '@/components/MapMarkerTweakController/components/ModifierCard.vue'
import TextUpdate from '@/components/MapMarkerTweakController/core/CardImpls/TextUpdate.vue'
import {
  EnumModifier,
  TextModifier,
  TimeModifier,
} from '@/components/MapMarkerTweakController/core/modifiers'
import { useTweaks } from '@/components/MapMarkerTweakController/hooks/useTweaks'

const text = (type: string, field: 'markerTitle' | 'content' = 'markerTitle') =>
  new TextModifier({ field, type, label: field })

// 接口生成类型把可接收的 JSON 标量统一声明为 object。
const withValue = (value: unknown): TweakConfigMetaVo => ({ value: value as object })

const ElInput = defineComponent({
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template:
    '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
})

describe('批量编辑草稿', () => {
  it('需要参数的文本操作拦住空卡，静态操作及有意留空的替换目标可用', () => {
    for (const type of [
      'update',
      'prepend',
      'append',
      'replace',
      'replaceRegex',
      'removeLeft',
      'removeRight',
    ]) {
      expect(text(type).validate({}), type).toBeTruthy()
    }
    for (const type of ['trimLeft', 'trimRight']) {
      expect(text(type).validate({})).toBeUndefined()
    }
    expect(text('update').validate(withValue(''))).toBeTruthy()
    expect(text('update').validate(withValue('  '))).toBeTruthy()
    expect(text('update', 'content').validate(withValue('\n '))).toBeTruthy()
    expect(text('update', 'content').validate({})).toBeTruthy()
    expect(text('update', 'content').validate(withValue(''))).toBeUndefined()
    expect(text('prepend').validate(withValue(' '))).toBeUndefined()
    expect(text('replace').validate({ test: '旧版', replace: '' })).toBeUndefined()
    expect(text('replace').validate({ test: ' ' })).toBeTruthy()
    expect(text('removeLeft').validate({ test: ' ' })).toBeUndefined()
  })

  it('刷新时间和显示状态需要显式选择，数值 0 是有效选择', () => {
    const time = new TimeModifier({ field: 'refreshTime', type: 'update', label: '刷新时间' })
    const flag = new EnumModifier({
      field: 'hiddenFlag',
      type: 'update',
      label: '显示状态',
      options: [{ value: 0, label: '显示' }],
      optionMap: new Map([[0, '显示']]),
    })
    for (const modifier of [time, flag]) {
      expect(modifier.validate({})).toBeTruthy()
      expect(modifier.validate(withValue(0))).toBeUndefined()
    }
    expect(time.validate(withValue(-1))).toBeUndefined()
    expect(time.validate(withValue(''))).toBeTruthy()
    expect(flag.validate(withValue(999))).toBeTruthy()
  })

  it('编辑描述时删光输入会回到未填写，只有勾选清空描述才提交空串', async () => {
    const meta = ref<TweakConfigMetaVo>({})
    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(TextUpdate, {
            options: { field: 'content', label: '描述', type: 'update' },
            modelValue: meta.value,
            'onUpdate:modelValue': value => {
              meta.value = value
            },
          }),
      }),
      { global: { components: { ElInput } } },
    )
    try {
      await wrapper.get('textarea').setValue('临时输入')
      await wrapper.get('textarea').setValue('')
      expect(meta.value.value).toBeUndefined()
      const clear = wrapper.get('input[type="checkbox"]')
      await clear.setValue(true)
      expect(meta.value.value).toBe('')
      await clear.setValue(false)
      expect(meta.value.value).toBeUndefined()
    } finally {
      wrapper.unmount()
    }
  })

  it('正则由合法改为无效时，保留当前输入、提示错误并停止预览旧规则；修正后恢复', async () => {
    const marker = { markerTitle: 'AB' } as GSMarkerInfo
    const batch = useTweaks(computed(() => [marker]))
    batch.createTweak(['title', 'replaceRegex'])
    const [step] = batch.tweakList.value
    batch.tweakData.value.set(step.id, { test: 'A', replace: 'X' })
    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(ModifierCard, {
            modifier: step.modifier,
            index: 0,
            selectedIndex: 0,
            modelValue: batch.tweakData.value.get(step.id)!,
            'onUpdate:modelValue': meta => batch.tweakData.value.set(step.id, meta),
          }),
      }),
      { global: { components: { ElInput }, stubs: { ElButton: true } } },
    )
    try {
      await vi.waitFor(() => expect(wrapper.find('textarea').exists()).toBe(true))
      expect(batch.modifiedMarkerList.value[0].newData.markerTitle).toBe('XB')
      const search = wrapper.get('textarea')
      await search.setValue('[')
      expect(batch.tweakData.value.get(step.id)?.test).toBe('[')
      expect(wrapper.get('[role="alert"]').text()).toContain('正则')
      expect(batch.modifiedMarkerList.value[0].newData.markerTitle).toBe('AB')
      await search.setValue('B')
      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
      expect(batch.modifiedMarkerList.value[0].newData.markerTitle).toBe('AX')
    } finally {
      wrapper.unmount()
    }
  })
})
