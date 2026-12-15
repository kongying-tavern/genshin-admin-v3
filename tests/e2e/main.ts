import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { createPinia } from 'pinia'
import { createApp, h } from 'vue'
import Apis from '@/api/alova'
import AppDialogProvider from '@/components/AppDialog/AppDialogProvider.vue'
import IconManager from '@/pages/pageIconManager/IconManager.vue'
import { useIconStore } from '@/stores/icon'
import MarkerImage from './MarkerImage.vue'
import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'
import '@/style/app.scss'
import 'element-plus/dist/index.css'

Reflect.set(globalThis, 'Apis', Apis)

const pinia = createPinia()
const markerImage = new URLSearchParams(location.search).has('markerImage')
createApp({ render: () => (markerImage ? h(MarkerImage) : [h(IconManager), h(AppDialogProvider)]) })
  .use(pinia)
  .use(ElementPlus, { locale: zhCn })
  .mount('#app')

if (!markerImage) void useIconStore(pinia).update()
