import type { ElFormType } from '@/shared'
import type { ItemFormRules } from '@/utils'
import { useFetchHook } from '@/hooks'
import { useUserStore } from '@/stores'
import { useValidateStatus } from './useValidateStatus'

/** 登录逻辑封装 */
export const useLoginForm = () => {
  const userStore = useUserStore()

  const formRef = ref<ElFormType | null>(null)
  const loginError = ref('')

  const loginForm = ref<OauthAPI.SysTokenVO>({
    grant_type: 'password',
    username: import.meta.env.VITE_AUTO_COMPLETE_USERNAME ?? '',
    password: import.meta.env.VITE_AUTO_COMPLETE_PASSWORD ?? '',
  })

  const { isValid, handleValidate } = useValidateStatus({
    keys: [],
  })

  const rules: ItemFormRules<OauthAPI.SysTokenVO> = {
    username: {
      required: true,
      validator: (_, v: string, callback) => {
        if (!v.length) return callback('不能为空')
        if (v.match(/\s/)) return callback('不能包含空白字符')
        callback()
      },
    },
    password: {
      required: true,
      validator: (_, v: string, callback) => {
        if (!v.length) return callback('不能为空')
        if (v.match(/\s/)) return callback('不能包含空白字符')
        callback()
      },
    },
  }

  const {
    refresh: submit,
    onSuccess,
    onError,
    ...rest
  } = useFetchHook({
    onRequest: () => userStore.login(loginForm.value),
  })

  const login = async () => {
    loginError.value = ''
    try {
      await formRef.value?.validate()
      await submit()
    } catch {
      // cancel, no error
    }
  }

  onError(err => {
    if (err.message === 'Bad credentials') err.message = '账号或密码错误'
    loginError.value = err.message.trim() || '登录失败，请重试'
  })

  return {
    formRef,
    rules,
    loginForm,
    loginError,
    isValid,
    handleValidate,
    login,
    onSuccess,
    onError,
    ...rest,
  }
}
