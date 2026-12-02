import { shallowReadonly, shallowRef } from 'vue'
import { gitInfo } from 'virtual:git-info'

const current = shallowRef(gitInfo)
export const appGitInfo = shallowReadonly(current)

if (import.meta.hot) {
  import.meta.hot.accept('virtual:git-info', module => {
    if (module) current.value = module.gitInfo
  })
}
