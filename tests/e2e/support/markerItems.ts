import type { MarkerVo } from '@/api/alova/globals'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { createPinia, defineStore } from 'pinia'
import { createApp, h, ref, watch } from 'vue'
import MarkerForm from '@/components/MarkerModifyer/components/MarkerForm.vue'
import { useAreaStore, useItemStore, useItemTypeStore } from '@/stores'
import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'
import '@/style/app.scss'
import 'element-plus/dist/index.css'

const pinia = createPinia()
const areaList = [
  { id: 1, parentId: -1, code: 'C:MD', name: '蒙德', isFinal: false },
  { id: 2, parentId: 1, code: 'A:MD:1', name: '星落山谷', isFinal: true },
  { id: 3, parentId: 1, code: 'A:MD:2', name: '苍风高地', isFinal: true },
]
const itemTypeList = ['采集物', '宝箱品质', '获取方式'].map((name, id) => ({
  id: id + 1,
  name,
  isFinal: true,
}))
const itemList = [
  { id: 1, areaId: 2, name: '精致的宝箱', typeIdList: [2] },
  { id: 2, areaId: 2, name: '普通的宝箱', typeIdList: [2] },
  { id: 3, areaId: 2, name: '解谜', typeIdList: [3] },
  { id: 4, areaId: 2, name: '限时挑战', typeIdList: [3] },
  { id: 5, areaId: 2, name: '甜甜花', typeIdList: [1] },
  { id: 6, areaId: 3, name: '解谜', typeIdList: [3] },
  { id: 7, areaId: 3, name: '普通的宝箱', typeIdList: [2] },
]

// 只替换测试数据源，让选择器、表单联动、校验和弹窗布局走真实组件。
defineStore(useAreaStore.$id, () => ({
  areaList,
  areaCodeMap: new Map(areaList.map(area => [area.code, area])),
  areaIdMap: new Map(areaList.map(area => [area.id, area])),
}))(pinia)
defineStore(useItemStore.$id, () => ({
  itemList,
  itemIdMap: new Map(itemList.map(item => [item.id, item])),
}))(pinia)
defineStore(useItemTypeStore.$id, () => ({
  itemTypeList,
  itemTypeIdMap: new Map(itemTypeList.map(type => [type.id, type])),
}))(pinia)

const form = ref<InstanceType<typeof MarkerForm>>()
const draft = ref<MarkerVo>({
  markerTitle: '宝箱',
  hiddenFlag: 0,
  extra: {},
  picture: '',
  itemList: [{ itemId: 1, count: 2 }],
})
const changes = ref(0)
watch(
  () => draft.value.itemList,
  () => changes.value++,
  { flush: 'sync', deep: true },
)
const result = ref('')
const validate = async () => {
  result.value = await form.value!.validate().then(
    () => '通过',
    () => '未通过',
  )
}
const restore = () =>
  form.value!.setForm({
    itemList: [
      { itemId: 5, count: 1 },
      { itemId: 6, count: 1 },
    ],
  })

createApp({
  render: () => [
    h(
      MarkerForm,
      {
        ref: form,
        modelValue: draft.value,
        'onUpdate:modelValue': (value: MarkerVo) => {
          draft.value = value
        },
      },
      {
        footer: () => [
          h('button', { onClick: restore }, '回填多地区'),
          h('button', { onClick: validate }, '校验物品'),
        ],
      },
    ),
    h(
      'output',
      { hidden: true, 'data-changes': changes.value, 'data-result': result.value },
      JSON.stringify(draft.value.itemList),
    ),
  ],
})
  .use(pinia)
  .use(ElementPlus, { locale: zhCn })
  .mount('#app')
