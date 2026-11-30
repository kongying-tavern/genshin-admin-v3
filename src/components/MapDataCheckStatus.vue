<script setup lang="ts">
const props = defineProps<{
  active: boolean
  percentage: number
}>()

const visible = ref(props.active)
const percentageText = computed(() => Math.floor(props.percentage))
let entering = false

watch(
  () => props.active,
  active => {
    if (active || !entering) visible.value = active
  },
)

const beforeEnter = () => {
  entering = true
}

const afterEnter = () => {
  entering = false
  // 很快结束的核对也先展开，再展示完成进度和退场。
  visible.value = props.active
}
</script>

<template>
  <Transition name="map-check" appear @before-enter="beforeEnter" @after-enter="afterEnter">
    <div
      v-show="visible"
      class="map-check"
      role="progressbar"
      aria-label="正在核对地图数据"
      :aria-valuenow="percentageText"
    >
      <svg class="map-check__outline" aria-hidden="true">
        <rect class="map-check__track" />
        <rect
          class="map-check__progress"
          pathLength="100"
          stroke-dasharray="100 100"
          :stroke-dashoffset="100 - percentage"
        />
      </svg>
      <div class="map-check__content">
        <span>正在核对</span>
        <span class="map-check__percentage">{{ percentageText }}%</span>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.map-check {
  --pill-height: 40px;
  --pill-width: 148px;
  --progress-color: #8acaff;
  --progress-duration: 300ms;
  position: absolute;
  inset-block-start: max(12px, env(safe-area-inset-top, 0px));
  left: 50%;
  z-index: 10;
  translate: -50% 0;
  width: var(--pill-width);
  max-width: calc(100% - 24px);
  height: var(--pill-height);
  overflow: hidden;
  border-radius: 999px;
  background: rgb(27 38 51 / 94%);
  color: #f6f8fa;
  box-shadow: 0 4px 16px rgb(0 0 0 / 28%);
  pointer-events: none;
}

.map-check__outline {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  stroke-width: 2px;
}

.map-check__outline rect {
  x: 1px;
  y: 1px;
  width: calc(100% - 2px);
  height: calc(100% - 2px);
  rx: calc(var(--pill-height) / 2 - 1px);
}

.map-check__track {
  stroke: rgb(207 230 255 / 22%);
}

.map-check__progress {
  stroke: var(--progress-color);
  transition: stroke-dashoffset var(--progress-duration) cubic-bezier(0.22, 1, 0.36, 1);
}

.map-check__content {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 500;
}

.map-check__percentage {
  min-width: 4ch;
  text-align: right;
  color: var(--progress-color);
  font-variant-numeric: tabular-nums;
}

.map-check-enter-active {
  animation: map-check-expand 440ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.map-check-enter-active .map-check__content {
  animation: map-check-reveal 210ms 180ms ease-out both;
}

.map-check-leave-active {
  --leave-delay: calc(var(--progress-duration) + 80ms);
  animation: map-check-collapse 360ms var(--leave-delay) cubic-bezier(0.5, 0, 0.22, 1) both;
}

.map-check-leave-active .map-check__content {
  animation: map-check-reveal 120ms var(--leave-delay) ease-in reverse both;
}

@keyframes map-check-expand {
  from {
    width: var(--pill-height);
    scale: 0.65;
    opacity: 0;
  }

  26% {
    width: var(--pill-height);
    scale: 1;
    opacity: 1;
  }

  to {
    width: var(--pill-width);
  }
}

@keyframes map-check-collapse {
  from {
    width: var(--pill-width);
  }

  70% {
    width: var(--pill-height);
    scale: 1;
    opacity: 1;
  }

  to {
    width: var(--pill-height);
    scale: 0.65;
    opacity: 0;
  }
}

@keyframes map-check-reveal {
  from {
    opacity: 0;
    translate: 0 3px;
  }

  to {
    opacity: 1;
    translate: 0 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .map-check-enter-active,
  .map-check-enter-active .map-check__content,
  .map-check-leave-active,
  .map-check-leave-active .map-check__content {
    animation: none;
  }

  .map-check__progress {
    transition: none;
  }
}
</style>
