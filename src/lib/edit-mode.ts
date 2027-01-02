import { ref } from 'vue';
import type { EditMode } from './types';

const STORAGE_KEY = 'inpaintx.edit-mode';

function isEditMode(value: string | null): value is EditMode {
  return value === 'paint' || value === 'region' || value === 'text' || value === 'watermark';
}

/** Restore the last selected mode so reloads and new images keep it. */
function readEditMode(): EditMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (isEditMode(raw)) return raw;
  } catch (error) {
    console.warn('Failed to read edit mode preference', error);
  }
  return 'paint';
}

/** Canvas interaction mode shared between the editor and settings. Persisted in localStorage. */
export const editMode = ref<EditMode>(readEditMode());

export function setEditMode(mode: EditMode): void {
  editMode.value = mode;
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch (error) {
    console.warn('Failed to save edit mode preference', error);
  }
}
