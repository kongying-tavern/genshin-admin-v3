<script lang="ts" setup>
import { Grid } from '@element-plus/icons-vue'
import { contentRefKey, tabNameRefKey } from '.'

const props = withDefaults(
  defineProps<{
    label?: string
    name?: string
    icon?: Component
    pressed?: boolean
    description?: string
  }>(),
  { pressed: undefined },
)

const emits = defineEmits<{
  (e: 'click', v: MouseEvent): void
}>()

const contentRef = inject(contentRefKey, ref())
const tabNameRef = inject(tabNameRefKey, ref())

const pressed = computed(() => (props.name ? tabNameRef.value === props.name : props.pressed))

const activeTab = (ev: MouseEvent) => {
  emits('click', ev)
  if (!props.name) return
  tabNameRef.value = props.name
}
</script>

<template>
  <div
    class="sider-menu-tab"
    :class="{ 'is-pressed': pressed, 'has-badge': $slots.badge }"
    :data-tab-label="label"
  >
    <button
      class="sider-menu-tab-hit"
      type="button"
      :aria-label="label"
      :aria-description="description"
      :aria-pressed="pressed"
      @click="activeTab"
    >
      <slot name="tab">
        <span class="sider-menu-tab-button">
          <slot name="icon" color="var(--icon-color)">
            <component :is="icon ?? Grid" style="color: var(--icon-color)" />
          </slot>
        </span>
      </slot>
    </button>
    <div v-if="$slots.badge" class="sider-menu-tab-badge">
      <slot name="badge" />
    </div>
    <Teleport v-if="contentRef && tabNameRef === name" :to="contentRef">
      <slot name="default" />
    </Teleport>
  </div>
</template>

<style scoped>
.sider-menu-tab {
  --tab-inset: 12px;
  --icon-padding: 5px;
  --icon-color: #d6be88;
  --scale: 1;
  --button-bg: transparent;
  --button-ring: transparent;

  position: relative;
  width: 72px;
  height: 72px;
  padding: var(--tab-inset);

  &.has-badge {
    --tab-inset: 10px;

    .sider-menu-tab-hit {
      border-radius: 8px;
    }
  }

  &:hover {
    --scale: 1.1;
    --button-bg: #374252;
    --icon-color: #ece5d8;
  }
  &:active,
  &.is-pressed {
    --button-bg: #ece5d8;
    --icon-color: #3b4255;
  }
}

.sider-menu-tab-button {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  padding: var(--icon-padding);
  scale: var(--scale);
  border-radius: 50%;
  background: var(--button-bg);
  box-shadow: inset 0 0 0 1px var(--button-ring);
  transition: all ease 150ms;
}

.sider-menu-tab-hit {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  border-radius: 50%;

  &:focus-visible {
    outline: 2px solid #f5deaa;
  }
}

.sider-menu-tab-badge {
  position: absolute;
  inset-inline: var(--tab-inset);
  inset-block-end: var(--tab-inset);
  display: grid;
  justify-items: center;
  pointer-events: none;
}
</style>
