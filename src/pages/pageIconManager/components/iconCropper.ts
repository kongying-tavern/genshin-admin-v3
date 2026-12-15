import type { IconVariant } from '../types'
import type { AppImageCropperProps } from '@/components/AppImageCropper/types'
import { ElMessage } from 'element-plus'

export const iconCropperProps = (
  variant: IconVariant,
  preview: boolean,
  disabledDelete: boolean,
): AppImageCropperProps => ({
  adjustable: true,
  viewportSize: 240,
  outputSize: 64,
  autoCropOnImageLoaded: false,
  allowDrop: true,
  controls: {
    select: true,
    delete: variant !== 'default' && (disabledDelete ? 'disabled' : true),
    original: true,
    preview,
    circle: true,
    rawSize: true,
    keepRatio: true,
    autoFit: true,
  },
})

export const onCropperError = (error: Error) => ElMessage.error(error.message)
