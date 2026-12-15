import type { FormRules } from 'element-plus'
import type { MarkerItems } from '../components/AddonItem/useMarkerItems'
import { requireCheck } from '@/utils'

export const useRules = (items: MarkerItems) => {
  const rules: FormRules = {
    areaCode: [requireCheck('change', '所属地区')],

    markerTitle: [requireCheck('change', '标题')],

    hiddenFlag: [requireCheck('change', '点位标识')],

    itemList: [
      {
        validator: (_, _value, callback) => {
          const issue = items.issue
          callback(issue ? new Error(issue.message) : undefined)
        },
        // 搜索和切换地区也会冒泡 change，关联缺项留到整表校验时处理。
        trigger: 'submit',
      },
    ],

    videoPath: [
      {
        validator: (_, videoPath: string = '') => {
          return !videoPath || /^https:\/\/www.bilibili.com\/video\/BV[a-zA-Z0-9]+/.test(videoPath)
        },
        message: '视频链接不正确(需要B站链接)',
        trigger: 'blur',
      },
    ],
  }

  return { rules }
}
