interface ReconciliationTask {
  pending: boolean
  readPercentage: () => number
}

export function useReconciliationProgress() {
  const tasks = shallowRef<ReconciliationTask[]>([])
  const progress = computed(() => {
    const current = tasks.value
    return {
      active: current.some(task => task.pending),
      percentage: current.length
        ? current.reduce((sum, task) => sum + task.readPercentage(), 0) / current.length
        : 0,
    }
  })

  const track = (readPercentage: () => number) => {
    const task = { pending: true, readPercentage }
    tasks.value = [...(progress.value.active ? tasks.value : []), task]

    return () => {
      const current = tasks.value
      if (!current.includes(task)) return
      // 保留本轮已结束的工作量，即使对应的管理器已开始下一次核对。
      const percentage = readPercentage()
      tasks.value = current.map(entry =>
        entry === task ? { pending: false, readPercentage: () => percentage } : entry,
      )
    }
  }

  const reset = () => {
    tasks.value = []
  }

  return { progress, track, reset }
}
