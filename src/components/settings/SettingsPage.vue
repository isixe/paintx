<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { refAutoReset } from '@vueuse/core';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CircleCheck,
  CircleExclamationPoint,
  Pin,
  Cpu,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  Info,
  LoaderCircle,
  MonitorDown,
  Moon,
  Package,
  Palette,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sun,
  Trash,
  UserRound,
  Wrench,
  Zap,
} from '@lucide/vue';
import AppHeader from '@/components/AppHeader.vue';
import RelatedTools from '@/components/RelatedTools.vue';
import Button from '@/components/ui/Button.vue';
import GithubIcon from '@/components/ui/GithubIcon.vue';
import Slider from '@/components/ui/Slider.vue';
import Switch from '@/components/ui/Switch.vue';
import { buttonVariants } from '@/components/ui/button-variants';
import { gpuAcceleration, initGpuAcceleration, setGpuAcceleration } from '@/lib/acceleration';
import {
  batchConcurrency,
  cpuCoreCount,
  initBatchConcurrency,
  maxBatchConcurrency,
  setBatchConcurrency,
} from '@/lib/concurrency';
import {
  ALL_MODELS,
  MODEL_CATEGORIES,
  OCR_MODELS,
  REGION_MODELS,
  type ModelCategoryId,
  type ModelDescKey,
  type ModelDescriptor,
  type OcrModelDescriptor,
  type RegionModelDescriptor,
} from '@/lib/config';
import { cn } from '@/lib/cn';
import { setEditMode } from '@/lib/edit-mode';
import { errorMessage } from '@/lib/error-log';
import { formatBytes } from '@/lib/image';
import { initLocale, t } from '@/lib/i18n';
import {
  clearCachedModel,
  initialModelId,
  initialOcrModelId,
  initialRegionModelId,
  initialWatermarkModelId,
  inspectCachedModel,
  loadModelBuffer,
  persistDefaultModelId,
  persistDefaultOcrModelId,
  persistDefaultRegionModelId,
  persistDefaultWatermarkModelId,
  persistSelectedModelId,
  persistSelectedOcrModelId,
  persistSelectedRegionModelId,
  persistSelectedWatermarkModelId,
  readDefaultModelId,
  readDefaultOcrModelId,
  readDefaultRegionModelId,
  readDefaultWatermarkModelId,
} from '@/lib/model';
import { applyTheme, initTheme, theme, toggleTheme } from '@/lib/theme';
import {
  availableUpdate,
  checkForUpdate,
  checkUpdatesOnStartup,
  initCheckUpdatesOnStartup,
  isDesktopApp,
  setCheckUpdatesOnStartup,
  type UpdateInfo,
} from '@/lib/update-check';
import { appVersion } from '@/lib/version';
import { navigate } from 'astro:transitions/client';

type SectionId = 'general' | 'model' | 'performance' | 'cache' | 'appearance' | 'about' | 'related-tools';

const isDesktop = isDesktopApp();

const sections = computed(() => {
  const allSections = [
    {
      id: 'general' as const,
      label: t('sectionGeneral'),
      description: t('sectionGeneralDescription'),
      heading: t('sectionGeneral'),
      intro: t('sectionGeneralIntro'),
      icon: Settings2,
    },
    {
      id: 'model' as const,
      label: t('sectionModel'),
      description: t('sectionModelDescription'),
      heading: t('sectionModel'),
      intro: t('sectionModelIntro'),
      icon: Cpu,
    },
    {
      id: 'performance' as const,
      label: t('sectionPerformance'),
      description: t('sectionPerformanceDescription'),
      heading: t('sectionPerformance'),
      intro: t('sectionPerformanceIntro'),
      icon: Zap,
    },
    {
      id: 'appearance' as const,
      label: t('sectionAppearance'),
      description: t('sectionAppearanceDescription'),
      heading: t('sectionAppearance'),
      intro: t('sectionAppearanceIntro'),
      icon: Palette,
    },
    {
      id: 'cache' as const,
      label: t('sectionCache'),
      description: t('sectionCacheDescription'),
      heading: t('sectionCache'),
      intro: t('sectionCacheIntro'),
      icon: HardDrive,
    },
    {
      id: 'related-tools' as const,
      label: t('relatedToolsTitle'),
      description: t('sectionRelatedToolsDescription'),
      heading: t('relatedToolsTitle'),
      intro: t('sectionRelatedToolsIntro'),
      icon: Wrench,
    },
    {
      id: 'about' as const,
      label: t('sectionAbout'),
      description: t('sectionAboutDescription'),
      heading: t('sectionAbout'),
      intro: t('sectionAboutIntro'),
      icon: Info,
    },
  ];
  return isDesktop ? allSections : allSections.filter((section) => section.id !== 'general');
});

const activeSection = ref<SectionId>('model');
const activeMeta = computed(
  () => sections.value.find((section) => section.id === activeSection.value) ?? sections.value[0],
);

type DownloadState = 'idle' | 'downloading' | 'done' | 'error';

interface ModelTask {
  status: DownloadState;
  loaded: number;
  total: number;
  error: string | null;
  source: string | null;
  cached: boolean;
  bytes: number;
}

function createTask(model: ModelDescriptor): ModelTask {
  return {
    status: 'idle',
    loaded: 0,
    total: model.expectedBytes,
    error: null,
    source: null,
    cached: false,
    bytes: 0,
  };
}

const modelTasks = reactive<Record<string, ModelTask>>(
  Object.fromEntries(ALL_MODELS.map((model) => [model.id, createTask(model)])),
);
const selectedModelId = ref(initialModelId());
const selectedRegionModelId = ref(initialRegionModelId());
const selectedOcrModelId = ref(initialOcrModelId());
const selectedWatermarkModelId = ref(initialWatermarkModelId());
const defaultModelId = ref(readDefaultModelId());
const defaultRegionModelId = ref(readDefaultRegionModelId());
const defaultOcrModelId = ref(readDefaultOcrModelId());
const defaultWatermarkModelId = ref(readDefaultWatermarkModelId());

const activeModelCategory = ref<ModelCategoryId>('inpaint');

/**
 * A single settings model card. Inpainting categories render one card per
 * model file; the segment category renders one card per whole region model
 * (e.g. MobileSAM bundles an encoder and a decoder that download together);
 * the ocr category renders one card per whole OCR bundle (detector,
 * recognizer and dictionary download together).
 */
interface SettingsModelCard {
  key: string;
  label: string;
  descKey: ModelDescKey;
  /** Model files that make up the card; one for inpainting, several for region. */
  files: ModelDescriptor[];
  selected: boolean;
  cached: boolean;
  downloading: boolean;
  loaded: number;
  total: number;
  bytes: number;
  expectedBytes: number;
  isRegion: boolean;
  isOcr: boolean;
  isWatermark: boolean;
  isDefaultModel: boolean;
}

const regionModelsById = new Map(REGION_MODELS.map((region) => [region.id, region]));
const ocrModelsById = new Map(OCR_MODELS.map((ocr) => [ocr.id, ocr]));

function buildInpaintCard(model: ModelDescriptor): SettingsModelCard {
  const task = modelTasks[model.id];
  return {
    key: model.id,
    label: model.label,
    descKey: model.descKey,
    files: [model],
    selected: model.id === selectedModelId.value,
    cached: task.cached,
    downloading: task.status === 'downloading',
    loaded: task.loaded,
    total: task.total,
    bytes: task.bytes,
    expectedBytes: model.expectedBytes,
    isRegion: false,
    isOcr: false,
    isWatermark: false,
    isDefaultModel: model.id === defaultModelId.value,
  };
}

function buildRegionCard(region: RegionModelDescriptor): SettingsModelCard {
  const tasks = region.models.map((file) => modelTasks[file.id]);
  return {
    key: region.id,
    label: region.label,
    descKey: region.descKey,
    files: region.models,
    selected: region.id === selectedRegionModelId.value,
    cached: tasks.every((task) => task.cached),
    downloading: tasks.some((task) => task.status === 'downloading'),
    loaded: tasks.reduce((sum, task) => sum + task.loaded, 0),
    total: tasks.reduce((sum, task) => sum + task.total, 0),
    bytes: tasks.reduce((sum, task) => sum + task.bytes, 0),
    expectedBytes: region.expectedBytes,
    isRegion: true,
    isOcr: false,
    isWatermark: false,
    isDefaultModel: region.id === defaultRegionModelId.value,
  };
}

function buildOcrCard(ocr: OcrModelDescriptor): SettingsModelCard {
  const tasks = ocr.models.map((file) => modelTasks[file.id]);
  return {
    key: ocr.id,
    label: ocr.label,
    descKey: ocr.descKey,
    files: ocr.models,
    selected: ocr.id === selectedOcrModelId.value,
    cached: tasks.every((task) => task.cached),
    downloading: tasks.some((task) => task.status === 'downloading'),
    loaded: tasks.reduce((sum, task) => sum + task.loaded, 0),
    total: tasks.reduce((sum, task) => sum + task.total, 0),
    bytes: tasks.reduce((sum, task) => sum + task.bytes, 0),
    expectedBytes: ocr.expectedBytes,
    isRegion: false,
    isOcr: true,
    isWatermark: false,
    isDefaultModel: ocr.id === defaultOcrModelId.value,
  };
}

function buildWatermarkCard(model: ModelDescriptor): SettingsModelCard {
  const task = modelTasks[model.id];
  return {
    key: model.id,
    label: model.label,
    descKey: model.descKey,
    files: [model],
    selected: model.id === selectedWatermarkModelId.value,
    cached: task.cached,
    downloading: task.status === 'downloading',
    loaded: task.loaded,
    total: task.total,
    bytes: task.bytes,
    expectedBytes: model.expectedBytes,
    isRegion: false,
    isOcr: false,
    isWatermark: true,
    isDefaultModel: model.id === defaultWatermarkModelId.value,
  };
}

const activeModelCards = computed(() =>
  MODEL_CATEGORIES.filter((category) => category.id === activeModelCategory.value).flatMap((category) =>
    category.groups.map((group) => ({
      group,
      cards: group.ocrs
        ? group.ocrs.flatMap((ocr) => {
            const descriptor = ocrModelsById.get(ocr.id);
            return descriptor ? [buildOcrCard(descriptor)] : [];
          })
        : group.regions
          ? group.regions.flatMap((region) => {
              const descriptor = regionModelsById.get(region.id);
              return descriptor ? [buildRegionCard(descriptor)] : [];
            })
          : category.id === 'watermark'
            ? group.models.map(buildWatermarkCard)
            : group.models.map(buildInpaintCard),
    })),
  ),
);

function cardProgressPercent(card: SettingsModelCard): number {
  if (!card.total) return 0;
  return Math.min(100, Math.round((card.loaded / card.total) * 100));
}

function modelCategoryLabel(id: ModelCategoryId): string {
  if (id === 'inpaint') return t('modelTabInpaint');
  if (id === 'ocr') return t('modelTabOcr');
  if (id === 'watermark') return t('modelTabWatermark');
  return t('modelTabSegment');
}

const cachedModels = computed(() => ALL_MODELS.filter((model) => modelTasks[model.id].cached));

const collapsedModelGroups = ref(new Set<string>());

function toggleModelGroup(groupId: string) {
  const next = new Set(collapsedModelGroups.value);
  if (next.has(groupId)) next.delete(groupId);
  else next.add(groupId);
  collapsedModelGroups.value = next;
}
const totalCachedBytes = computed(() =>
  cachedModels.value.reduce((sum, model) => sum + modelTasks[model.id].bytes, 0),
);
const cacheBytes = computed(() => formatBytes(totalCachedBytes.value));
const anyDownloading = computed(() =>
  ALL_MODELS.some((model) => modelTasks[model.id].status === 'downloading'),
);

const toast = refAutoReset<{ message: string; kind: 'info' | 'success' | 'error' } | null>(null, 4200);

const downloadControllers = new Map<string, AbortController>();

function showToast(message: string, kind: 'info' | 'success' | 'error' = 'info') {
  toast.value = { message, kind };
}

async function refreshCacheInfo() {
  await Promise.all(
    ALL_MODELS.map(async (model) => {
      const task = modelTasks[model.id];
      if (task.status === 'downloading') return;
      try {
        const info = await inspectCachedModel(model);
        if (isTaskDownloading(task)) return;
        if (info) {
          task.cached = true;
          task.bytes = info.bytes;
          task.loaded = info.bytes;
          task.total = info.bytes;
          task.error = null;
          task.status = 'done';
        } else {
          task.cached = false;
          task.bytes = 0;
          task.loaded = 0;
          task.total = model.expectedBytes;
          if (task.status === 'done') task.status = 'idle';
        }
      } catch (error) {
        console.warn(t('warnReadCacheInfo'), error);
      }
    }),
  );
}

/** Re-checked as a predicate so reactive updates during awaits are not narrowed away. */
function isTaskDownloading(task: ModelTask): boolean {
  return task.status === 'downloading';
}

function handleSetDefaultModel(model: ModelDescriptor) {
  if (defaultModelId.value === model.id) return;
  defaultModelId.value = model.id;
  persistDefaultModelId(model.id);
  showToast(t('toastDefaultModelSet', { label: model.label }), 'success');
}

function handleSetDefaultRegionModel(region: RegionModelDescriptor) {
  if (defaultRegionModelId.value === region.id) return;
  defaultRegionModelId.value = region.id;
  persistDefaultRegionModelId(region.id);
  showToast(t('toastDefaultModelSet', { label: region.label }), 'success');
}

function handleSetDefaultOcrModel(ocr: OcrModelDescriptor) {
  if (defaultOcrModelId.value === ocr.id) return;
  defaultOcrModelId.value = ocr.id;
  persistDefaultOcrModelId(ocr.id);
  showToast(t('toastDefaultModelSet', { label: ocr.label }), 'success');
}

function handleSetDefaultWatermarkModel(model: ModelDescriptor) {
  if (defaultWatermarkModelId.value === model.id) return;
  defaultWatermarkModelId.value = model.id;
  persistDefaultWatermarkModelId(model.id);
  showToast(t('toastDefaultModelSet', { label: model.label }), 'success');
}

/** Pin action shared by inpaint file cards and bundled region/OCR model cards. */
function handleCardSetDefault(card: SettingsModelCard) {
  if (card.isOcr) {
    const ocr = ocrModelsById.get(card.key);
    if (ocr) handleSetDefaultOcrModel(ocr);
    return;
  }
  if (card.isRegion) {
    const region = regionModelsById.get(card.key);
    if (region) handleSetDefaultRegionModel(region);
    return;
  }
  if (card.isWatermark) {
    handleSetDefaultWatermarkModel(card.files[0]);
    return;
  }
  handleSetDefaultModel(card.files[0]);
}

function handleToggleGpu(enabled: boolean) {
  if (enabled === gpuAcceleration.value) return;
  setGpuAcceleration(enabled);
  showToast(enabled ? t('toastGpuOn') : t('toastCpuOn'), 'success');
}

function handleToggleUpdateCheck(enabled: boolean) {
  if (enabled === checkUpdatesOnStartup.value) return;
  setCheckUpdatesOnStartup(enabled);
  showToast(enabled ? t('toastUpdateCheckOn') : t('toastUpdateCheckOff'), 'success');
}

const checkingUpdates = ref(false);
const MIN_UPDATE_CHECK_MS = 2000;

async function handleCheckUpdate() {
  if (checkingUpdates.value) return;
  checkingUpdates.value = true;
  const startedAt = Date.now();

  let info: UpdateInfo | null = null;
  let failed = false;
  try {
    info = await checkForUpdate();
  } catch (error) {
    failed = true;
    console.warn(t('updateCheckFailed'), error);
  }

  const remaining = MIN_UPDATE_CHECK_MS - (Date.now() - startedAt);
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));

  if (failed) {
    showToast(t('updateCheckFailed'), 'error');
  } else if (info) {
    availableUpdate.value = info;
    showToast(t('updateNoticeDescription', { version: info.latestVersion }), 'info');
  } else {
    availableUpdate.value = null;
    showToast(t('alreadyLatestVersion'), 'success');
  }
  checkingUpdates.value = false;
}

const cpuCores = computed(() => cpuCoreCount());
const concurrencyMax = computed(() => maxBatchConcurrency());

function handleConcurrencyChange(value: number) {
  if (value === batchConcurrency.value) return;
  setBatchConcurrency(value);
  showToast(t('toastConcurrencySet', { count: batchConcurrency.value }), 'success');
}

function handleCardSelect(card: SettingsModelCard) {
  if (card.downloading) return;
  if (card.isOcr) {
    if (selectedOcrModelId.value !== card.key) {
      selectedOcrModelId.value = card.key;
      persistSelectedOcrModelId(card.key);
    }
    setEditMode('text');
    navigate('/');
    return;
  }
  if (card.isWatermark) {
    if (selectedWatermarkModelId.value !== card.key) {
      selectedWatermarkModelId.value = card.key;
      persistSelectedWatermarkModelId(card.key);
    }
    setEditMode('watermark');
    navigate('/');
    return;
  }
  if (card.isRegion) {
    if (selectedRegionModelId.value !== card.key) {
      selectedRegionModelId.value = card.key;
      persistSelectedRegionModelId(card.key);
    }
    setEditMode('region');
  } else if (selectedModelId.value !== card.files[0].id) {
    selectedModelId.value = card.files[0].id;
    persistSelectedModelId(card.files[0].id);
  }
  navigate('/');
}

async function handleDownloadModel(model: ModelDescriptor) {
  const task = modelTasks[model.id];
  if (task.status === 'downloading') return;

  if (task.cached) {
    showToast(t('toastAlreadyCached', { label: model.label }), 'info');
    return;
  }

  const controller = new AbortController();
  downloadControllers.set(model.id, controller);

  task.status = 'downloading';
  task.loaded = 0;
  task.total = model.expectedBytes;
  task.error = null;
  task.source = null;

  try {
    const result = await loadModelBuffer({
      model,
      signal: controller.signal,
      onProgress: (loaded, total) => {
        if (downloadControllers.get(model.id) !== controller) return;
        task.loaded = loaded;
        task.total = total || model.expectedBytes;
      },
    });
    if (downloadControllers.get(model.id) !== controller) return;

    if (result.cached) {
      task.loaded = result.buffer.byteLength;
      task.total = result.buffer.byteLength;
      task.bytes = result.buffer.byteLength;
      task.source = result.source;
      task.cached = true;
      task.status = 'done';
      task.error = null;
      showToast(
        t('toastModelDownloaded', {
          label: model.label,
          size: formatBytes(result.buffer.byteLength),
        }),
        'success',
      );
    } else {
      task.status = 'error';
      task.cached = false;
      task.bytes = 0;
      task.loaded = 0;
      task.total = model.expectedBytes;
      task.error = t('errCacheWriteFailed');
      showToast(t('toastCacheWriteFailed', { label: model.label }), 'error');
    }
  } catch (error) {
    if (downloadControllers.get(model.id) !== controller) return;
    if (controller.signal.aborted) {
      task.status = task.cached ? 'done' : 'idle';
      task.loaded = task.cached ? task.bytes : 0;
      task.total = task.cached ? task.bytes : model.expectedBytes;
      return;
    }
    task.status = 'error';
    task.error = errorMessage(error);
    showToast(t('toastModelDownloadFailed', { error: task.error }), 'error');
  } finally {
    if (downloadControllers.get(model.id) === controller) {
      downloadControllers.delete(model.id);
    }
  }
}

function handleCardDownload(card: SettingsModelCard) {
  if (card.isOcr) {
    const ocr = ocrModelsById.get(card.key);
    if (ocr) void handleDownloadRegionModel(ocr);
    return;
  }
  if (card.isRegion) {
    const region = regionModelsById.get(card.key);
    if (region) void handleDownloadRegionModel(region);
    return;
  }
  const model = card.files[0];
  const task = modelTasks[model.id];
  if (task.status === 'downloading') return;
  if (task.cached) {
    void refreshCacheInfo();
    return;
  }
  void handleDownloadModel(model);
}

async function handleCardDelete(card: SettingsModelCard) {
  if (card.isOcr) {
    const ocr = ocrModelsById.get(card.key);
    if (ocr) await handleDeleteRegionModel(ocr);
    return;
  }
  if (card.isRegion) {
    const region = regionModelsById.get(card.key);
    if (region) await handleDeleteRegionModel(region);
    return;
  }
  await handleDeleteModel(card.files[0]);
}

/**
 * Downloads every file of a bundled model (region or OCR) together so its
 * files land as one unit, mirroring how the workers always load them together.
 */
async function handleDownloadRegionModel(region: RegionModelDescriptor | OcrModelDescriptor) {
  const tasks = region.models.map((file) => modelTasks[file.id]);
  if (tasks.some((task) => task.status === 'downloading')) return;
  if (tasks.every((task) => task.cached)) {
    showToast(t('toastAlreadyCached', { label: region.label }), 'info');
    return;
  }

  const controller = new AbortController();
  downloadControllers.set(region.id, controller);

  tasks.forEach((task, index) => {
    task.status = 'downloading';
    task.loaded = 0;
    task.total = region.models[index].expectedBytes;
    task.error = null;
    task.source = null;
  });

  try {
    const results = await Promise.all(
      region.models.map((file) =>
        loadModelBuffer({
          model: file,
          signal: controller.signal,
          onProgress: (loaded, total) => {
            if (downloadControllers.get(region.id) !== controller) return;
            const task = modelTasks[file.id];
            task.loaded = loaded;
            task.total = total || file.expectedBytes;
          },
        }),
      ),
    );
    if (downloadControllers.get(region.id) !== controller) return;

    if (results.every((result) => result.cached)) {
      results.forEach((result, index) => {
        const task = modelTasks[region.models[index].id];
        task.loaded = result.buffer.byteLength;
        task.total = result.buffer.byteLength;
        task.bytes = result.buffer.byteLength;
        task.source = result.source;
        task.cached = true;
        task.status = 'done';
        task.error = null;
      });
      const totalBytes = results.reduce((sum, result) => sum + result.buffer.byteLength, 0);
      showToast(t('toastModelDownloaded', { label: region.label, size: formatBytes(totalBytes) }), 'success');
    } else {
      results.forEach((result, index) => {
        if (result.cached) return;
        const task = modelTasks[region.models[index].id];
        task.status = 'error';
        task.cached = false;
        task.bytes = 0;
        task.loaded = 0;
        task.total = region.models[index].expectedBytes;
        task.error = t('errCacheWriteFailed');
      });
      showToast(t('toastCacheWriteFailed', { label: region.label }), 'error');
    }
  } catch (error) {
    if (downloadControllers.get(region.id) !== controller) return;
    if (controller.signal.aborted) {
      tasks.forEach((task, index) => {
        task.status = task.cached ? 'done' : 'idle';
        task.loaded = task.cached ? task.bytes : 0;
        task.total = task.cached ? task.bytes : region.models[index].expectedBytes;
      });
      return;
    }
    const message = errorMessage(error);
    tasks.forEach((task) => {
      task.status = 'error';
      task.error = message;
    });
    showToast(t('toastModelDownloadFailed', { error: message }), 'error');
  } finally {
    if (downloadControllers.get(region.id) === controller) {
      downloadControllers.delete(region.id);
    }
  }
}

async function handleDeleteRegionModel(region: RegionModelDescriptor | OcrModelDescriptor) {
  const tasks = region.models.map((file) => modelTasks[file.id]);
  if (!tasks.every((task) => task.cached) || tasks.some((task) => task.status === 'downloading')) {
    return;
  }
  try {
    await Promise.all(region.models.map((file) => clearCachedModel(file)));
    region.models.forEach((file) => {
      Object.assign(modelTasks[file.id], createTask(file));
    });
    showToast(t('toastModelsDeleted', { count: region.models.length }), 'info');
  } catch (error) {
    showToast(t('toastClearCacheFailed', { error: errorMessage(error) }), 'error');
  }
}

async function handleDeleteModel(model: ModelDescriptor) {
  const task = modelTasks[model.id];
  if (!task.cached || task.status === 'downloading') return;
  try {
    await clearCachedModel(model);
    Object.assign(modelTasks[model.id], createTask(model));
    showToast(t('toastModelsDeleted', { count: 1 }), 'info');
  } catch (error) {
    showToast(t('toastClearCacheFailed', { error: errorMessage(error) }), 'error');
  }
}

async function handleClearCache() {
  if (anyDownloading.value) return;
  const targets = ALL_MODELS.filter((model) => modelTasks[model.id].cached);
  if (!targets.length) return;

  const results = await Promise.allSettled(targets.map((model) => clearCachedModel(model)));
  let failed = 0;
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      failed += 1;
      return;
    }
    const model = targets[index];
    Object.assign(modelTasks[model.id], {
      status: 'idle',
      loaded: 0,
      total: model.expectedBytes,
      error: null,
      source: null,
      cached: false,
      bytes: 0,
    });
  });

  if (failed > 0) {
    showToast(t('toastBatchClearCacheFailed', { count: failed }), 'error');
  } else {
    showToast(t('toastBrowserCacheCleared'), 'info');
  }
}

onMounted(async () => {
  initTheme();
  initLocale();
  initGpuAcceleration();
  initBatchConcurrency();
  if (isDesktopApp()) initCheckUpdatesOnStartup();
  await refreshCacheInfo();
});

onBeforeUnmount(() => {
  for (const controller of downloadControllers.values()) controller.abort();
  downloadControllers.clear();
});
</script>

<template>
  <div class="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
    <AppHeader>
      <template #leading>
        <a
          href="/"
          class="inline-flex size-8 items-center justify-center gap-1.5 rounded-full border border-border bg-card/60 text-[12px] text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:w-auto sm:px-3"
          :title="t('backToEditor')"
          :aria-label="t('backToEditor')"
        >
          <ArrowLeft class="size-4" />
          <span class="hidden sm:inline">{{ t('backToEditor') }}</span>
        </a>

        <a
          v-if="!isDesktop"
          href="/download"
          class="inline-flex size-8 items-center justify-center gap-1.5 rounded-full border border-border bg-card/60 text-[12px] text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:w-auto sm:px-3"
          :title="t('downloadDesktop')"
          :aria-label="t('downloadDesktop')"
        >
          <MonitorDown class="size-4" />
          <span class="hidden sm:inline">{{ t('downloadDesktop') }}</span>
        </a>
      </template>
    </AppHeader>

    <div class="relative z-10 min-h-0 flex-1">
      <div class="mx-auto flex h-full w-full max-w-6xl flex-col lg:flex-row">
        <aside
          class="shrink-0 border-b border-border/80 bg-white lg:flex lg:h-full lg:w-64 lg:flex-col lg:border-r lg:border-b-0"
        >
          <div class="flex min-w-0 flex-col gap-3 p-3 sm:p-4 lg:flex-1 lg:gap-5 lg:p-5">
            <div class="hidden min-w-0 lg:block">
              <p class="text-[15px] font-semibold tracking-tight">
                {{ t('settingsTitle') }}
              </p>
              <p class="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
                {{ t('settingsSidebarDescription') }}
              </p>
            </div>

            <nav
              class="flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0"
              :aria-label="t('settingsNav')"
            >
              <button
                v-for="section in sections"
                :key="section.id"
                type="button"
                :aria-current="activeSection === section.id ? 'page' : undefined"
                :class="
                  cn(
                    'group flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none lg:w-full lg:gap-3 lg:text-[14px]',
                    activeSection === section.id
                      ? 'bg-primary/10 text-foreground ring-1 ring-primary/25'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )
                "
                @click="activeSection = section.id"
              >
                <component
                  :is="section.icon"
                  class="size-4 shrink-0"
                  :class="
                    activeSection === section.id
                      ? 'text-primary'
                      : 'text-muted-foreground group-hover:text-foreground'
                  "
                />
                <span class="text-[13px] font-medium whitespace-nowrap lg:hidden">{{ section.label }}</span>
                <span class="hidden min-w-0 flex-col lg:flex">
                  <span class="font-medium">{{ section.label }}</span>
                  <span class="truncate text-[12px] text-muted-foreground">{{ section.description }}</span>
                </span>
              </button>
            </nav>
          </div>
        </aside>

        <main
          class="min-h-0 min-w-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div class="mx-auto w-full max-w-3xl p-4 sm:p-6 lg:p-8">
            <header class="mb-6 space-y-1.5">
              <h1 class="text-[15px] font-semibold tracking-tight">
                {{ activeMeta.heading }}
              </h1>
              <p class="max-w-2xl text-[12px] leading-relaxed text-muted-foreground">
                {{ activeMeta.intro }}
              </p>
            </header>

            <div v-if="activeSection === 'model'">
              <div
                role="tablist"
                :aria-label="t('sectionModel')"
                class="mb-4 inline-flex items-center gap-1 rounded-xl border border-border/70 bg-muted/60 p-1"
              >
                <button
                  v-for="category in MODEL_CATEGORIES"
                  :key="category.id"
                  type="button"
                  role="tab"
                  :aria-selected="activeModelCategory === category.id"
                  :class="
                    cn(
                      'rounded-lg px-3 py-1.5 text-[12px] font-medium transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
                      activeModelCategory === category.id
                        ? 'bg-primary/10 text-primary ring-1 ring-primary/25'
                        : 'text-muted-foreground hover:text-foreground',
                    )
                  "
                  @click="activeModelCategory = category.id"
                >
                  {{ modelCategoryLabel(category.id) }}
                </button>
              </div>

              <section
                v-for="{ group, cards } in activeModelCards"
                :key="group.id"
                class="mt-3 mb-2 first:mt-0 last:mb-0"
              >
                <h3>
                  <button
                    type="button"
                    class="flex w-full items-center justify-between rounded-md px-1 py-1 text-left transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                    :aria-expanded="!collapsedModelGroups.has(group.id)"
                    @click="toggleModelGroup(group.id)"
                  >
                    <span class="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                      {{ group.label }}
                    </span>
                    <ChevronDown
                      class="size-3.5 text-muted-foreground transition-transform"
                      :class="collapsedModelGroups.has(group.id) ? '-rotate-90' : ''"
                      aria-hidden="true"
                    />
                  </button>
                </h3>
                <ul v-show="!collapsedModelGroups.has(group.id)" class="mt-2 space-y-2.5">
                  <li
                    v-for="card in cards"
                    :key="card.key"
                    class="flex cursor-pointer items-center gap-2.5 rounded-xl border bg-[#fff] p-3 transition"
                    :class="
                      card.selected
                        ? 'border-primary/60 ring-1 ring-primary/30'
                        : 'border-border/70 hover:border-border'
                    "
                    @click="handleCardSelect(card)"
                  >
                    <div class="min-w-0 flex-1">
                      <span class="block text-[15px] font-medium text-foreground">{{ card.label }}</span>
                      <span class="mt-1 block text-[12px] leading-relaxed text-muted-foreground">
                        {{ t(card.descKey) }}
                      </span>
                      <div
                        v-if="card.downloading"
                        class="mt-2.5 space-y-1"
                        role="progressbar"
                        :aria-label="t('downloadProgressAria', { label: card.label })"
                        aria-valuemin="0"
                        aria-valuemax="100"
                        :aria-valuenow="cardProgressPercent(card)"
                      >
                        <div
                          class="flex items-center justify-between gap-2 text-[12px] text-muted-foreground"
                        >
                          <span class="tabular">
                            {{ formatBytes(card.loaded) }} / {{ formatBytes(card.total) }}
                          </span>
                          <span class="font-medium tabular text-foreground">
                            {{ cardProgressPercent(card) }}%
                          </span>
                        </div>
                        <div class="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            class="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
                            :style="{
                              width: `${Math.max(2, cardProgressPercent(card))}%`,
                            }"
                          />
                        </div>
                      </div>
                      <p v-else class="mt-2 text-[12px] text-muted-foreground">
                        {{ formatBytes(card.cached ? card.bytes : card.expectedBytes) }}
                      </p>
                    </div>
                    <CircleCheck v-if="card.cached" class="size-4 shrink-0 text-success" aria-hidden="true" />
                    <div class="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
                        :disabled="card.downloading"
                        :title="card.cached ? t('reload') : t('modelDownload', { label: card.label })"
                        :aria-label="card.cached ? t('reload') : t('modelDownload', { label: card.label })"
                        @click.stop="handleCardDownload(card)"
                      >
                        <LoaderCircle v-if="card.downloading" class="size-3.5 animate-spin" />
                        <RefreshCw v-else-if="card.cached" class="size-3.5" />
                        <Download v-else class="size-3.5" />
                      </button>
                      <button
                        type="button"
                        class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
                        :disabled="!card.cached || card.downloading"
                        :title="t('modelDelete', { label: card.label })"
                        :aria-label="t('modelDelete', { label: card.label })"
                        @click.stop="handleCardDelete(card)"
                      >
                        <Trash class="size-3.5" />
                      </button>
                      <button
                        type="button"
                        class="inline-flex size-7 shrink-0 items-center justify-center rounded-md transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                        :class="
                          card.isDefaultModel ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                        "
                        :aria-pressed="card.isDefaultModel"
                        :aria-label="t('setDefaultModel', { label: card.label })"
                        :title="t('setDefaultModel', { label: card.label })"
                        @click.stop="handleCardSetDefault(card)"
                      >
                        <Pin class="size-3.5" :fill="card.isDefaultModel ? 'currentColor' : 'none'" />
                      </button>
                    </div>
                  </li>
                </ul>
              </section>
            </div>

            <div v-else-if="activeSection === 'performance'" class="space-y-6">
              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <div class="flex items-start justify-between gap-4">
                  <div class="flex min-w-0 items-start gap-3.5">
                    <span
                      class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-primary"
                    >
                      <Zap class="size-5" />
                    </span>
                    <div class="min-w-0 space-y-1">
                      <h2 class="text-[15px] font-medium">
                        {{ t('perfGpuHeading') }}
                      </h2>
                      <p class="text-[12px] leading-relaxed text-muted-foreground">
                        {{ t('perfGpuDescription') }}
                      </p>
                    </div>
                  </div>
                  <Switch
                    :model-value="gpuAcceleration"
                    class="mt-1 shrink-0"
                    :aria-label="t('perfGpuHeading')"
                    @update:model-value="handleToggleGpu"
                  />
                </div>
              </section>

              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <div class="flex items-start gap-3.5">
                  <span
                    class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-primary"
                  >
                    <Cpu class="size-5" />
                  </span>
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="flex items-start justify-between gap-3">
                      <h2 class="text-[15px] font-medium">
                        {{ t('perfConcurrencyHeading') }}
                      </h2>
                      <span
                        class="shrink-0 rounded-full border border-border px-2 py-0.5 text-[12px] tabular text-muted-foreground"
                      >
                        {{ t('perfConcurrencyValue', { count: batchConcurrency }) }}
                      </span>
                    </div>
                    <p class="text-[12px] leading-relaxed text-muted-foreground">
                      {{ t('perfConcurrencyDescription') }}
                    </p>
                  </div>
                </div>
                <div class="mt-4 space-y-1">
                  <Slider
                    :model-value="batchConcurrency"
                    :min="1"
                    :max="concurrencyMax"
                    :step="1"
                    :aria-label="t('perfConcurrencyHeading')"
                    @update:model-value="handleConcurrencyChange"
                  />
                  <div class="flex items-center justify-between text-[11px] tabular text-muted-foreground">
                    <span>1</span>
                    <span>
                      {{ t('perfConcurrencyMaxHint', { max: concurrencyMax, cores: cpuCores }) }}
                    </span>
                  </div>
                </div>
              </section>
            </div>

            <div v-else-if="activeSection === 'general'" class="space-y-6">
              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <div class="flex items-start justify-between gap-4">
                  <div class="flex min-w-0 items-start gap-3.5">
                    <span
                      class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-primary"
                    >
                      <Settings2 class="size-5" />
                    </span>
                    <div class="min-w-0 space-y-1">
                      <h2 class="text-[15px] font-medium">
                        {{ t('updateCheckHeading') }}
                      </h2>
                      <p class="text-[12px] leading-relaxed text-muted-foreground">
                        {{ t('updateCheckDescription') }}
                      </p>
                    </div>
                  </div>
                  <Switch
                    :model-value="checkUpdatesOnStartup"
                    class="mt-1 shrink-0"
                    :aria-label="t('updateCheckHeading')"
                    @update:model-value="handleToggleUpdateCheck"
                  />
                </div>
              </section>
            </div>

            <div v-else-if="activeSection === 'cache'" class="space-y-6">
              <section class="rounded-2xl border border-border bg-card/60 p-4 shadow-sm sm:p-5">
                <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div class="flex min-w-0 items-start gap-3.5">
                    <span
                      class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-primary"
                    >
                      <Database class="size-5" />
                    </span>
                    <div class="min-w-0 space-y-1">
                      <h2 class="text-[15px] font-medium">
                        {{ t('cacheHeading') }}
                      </h2>
                      <p class="text-[12px] leading-relaxed text-muted-foreground">
                        {{ t('cacheDescription') }}
                      </p>
                    </div>
                  </div>
                  <span
                    class="shrink-0 rounded-full border border-border px-2 py-0.5 text-[12px] tabular text-muted-foreground"
                  >
                    {{ cachedModels.length ? cacheBytes : '0 B' }}
                  </span>
                </div>

                <div class="mt-5 flex flex-wrap gap-2">
                  <Button
                    variant="destructive"
                    size="sm"
                    :disabled="anyDownloading || !cachedModels.length"
                    @click="handleClearCache"
                  >
                    <Trash class="size-3.5" />
                    {{ t('clearModelCache') }}
                  </Button>
                  <Button variant="outline" size="sm" :disabled="anyDownloading" @click="refreshCacheInfo">
                    <RefreshCw class="size-3.5" />
                    {{ t('reload') }}
                  </Button>
                </div>

                <p
                  class="mt-3 rounded-lg bg-muted/40 px-3 py-2.5 text-[12px] leading-relaxed text-muted-foreground"
                >
                  {{
                    cachedModels.length
                      ? t('cacheSummary', { count: cachedModels.length, size: cacheBytes })
                      : t('cacheEmpty')
                  }}
                </p>
              </section>

              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <h2 class="text-[15px] font-medium">
                  {{ t('spaceHeading') }}
                </h2>
                <ul class="mt-3 space-y-2.5">
                  <li class="flex items-start gap-2.5 text-[12px] leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>{{ t('spaceItem1') }}</span>
                  </li>
                  <li class="flex items-start gap-2.5 text-[12px] leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>{{ t('spaceItem2') }}</span>
                  </li>
                  <li class="flex items-start gap-2.5 text-[12px] leading-relaxed text-muted-foreground">
                    <Check class="mt-0.5 size-3.5 shrink-0 text-primary" />
                    <span>{{ t('spaceItem3') }}</span>
                  </li>
                </ul>
              </section>
            </div>

            <div v-else-if="activeSection === 'appearance'" class="space-y-6">
              <section class="grid gap-4 sm:grid-cols-2">
                <button
                  type="button"
                  :aria-pressed="theme === 'light'"
                  :class="
                    cn(
                      'rounded-2xl border p-4 text-left transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
                      theme === 'light'
                        ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/30'
                        : 'border-border bg-card/50 hover:border-primary/40 hover:bg-accent/50',
                    )
                  "
                  @click="applyTheme('light')"
                >
                  <div class="flex items-center justify-between gap-3">
                    <span class="flex items-center gap-2 text-[15px] font-medium">
                      <Sun class="size-4 text-primary" />
                      {{ t('lightMode') }}
                    </span>
                    <span
                      v-if="theme === 'light'"
                      class="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                    >
                      <Check class="size-3" />
                    </span>
                  </div>
                  <p class="mt-2 text-[12px] leading-relaxed text-muted-foreground">
                    {{ t('lightModeDescription') }}
                  </p>
                  <div class="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(0.985_0.002_250)]" />
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(1_0_0)]" />
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(0.955_0.005_250)]" />
                    <span class="h-9 rounded-md border border-black/10 bg-[oklch(0.56_0.13_160)]" />
                  </div>
                </button>

                <button
                  type="button"
                  :aria-pressed="theme === 'dark'"
                  :class="
                    cn(
                      'rounded-2xl border p-4 text-left transition focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
                      theme === 'dark'
                        ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/30'
                        : 'border-border bg-card/50 hover:border-primary/40 hover:bg-accent/50',
                    )
                  "
                  @click="applyTheme('dark')"
                >
                  <div class="flex items-center justify-between gap-3">
                    <span class="flex items-center gap-2 text-[15px] font-medium">
                      <Moon class="size-4 text-primary" />
                      {{ t('darkMode') }}
                    </span>
                    <span
                      v-if="theme === 'dark'"
                      class="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                    >
                      <Check class="size-3" />
                    </span>
                  </div>
                  <p class="mt-2 text-[12px] leading-relaxed text-muted-foreground">
                    {{ t('darkModeDescription') }}
                  </p>
                  <div class="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.155_0.008_260)]" />
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.185_0.009_260)]" />
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.245_0.01_260)]" />
                    <span class="h-9 rounded-md border border-white/10 bg-[oklch(0.74_0.14_160)]" />
                  </div>
                </button>
              </section>

              <section class="rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <div class="flex items-start gap-3">
                  <span
                    class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground"
                  >
                    <Palette class="size-4" />
                  </span>
                  <div class="space-y-1">
                    <h2 class="text-[15px] font-medium">
                      {{ t('themePreference') }}
                    </h2>
                    <p class="text-[12px] leading-relaxed text-muted-foreground">
                      {{ t('themePreferenceDescription') }}
                    </p>
                  </div>
                </div>
                <div
                  class="mt-4 flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/50 px-3.5 py-3"
                >
                  <div>
                    <p class="text-[12px] font-medium">
                      {{ t('currentTheme') }}
                    </p>
                    <p class="mt-0.5 text-[12px] text-muted-foreground">
                      {{ theme === 'dark' ? t('darkMode') : t('lightMode') }}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" @click="toggleTheme">
                    <Sun v-if="theme === 'dark'" class="size-3.5" />
                    <Moon v-else class="size-3.5" />
                    {{ theme === 'dark' ? t('themeToLight') : t('themeToDark') }}
                  </Button>
                </div>
              </section>
            </div>

            <div v-else-if="activeSection === 'about'" class="space-y-4">
              <a
                href="https://github.com/isixe/inpaintx"
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center gap-4 rounded-2xl border border-border/80 bg-card/40 p-4 transition hover:border-primary/40 hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:p-5"
              >
                <span
                  class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground"
                >
                  <GithubIcon class="size-5" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[15px] font-medium">
                    {{ t('githubRepo') }}
                  </span>
                  <span class="mt-0.5 block truncate text-[12px] text-muted-foreground">
                    github.com/isixe/inpaintx
                  </span>
                </span>
                <ExternalLink class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </a>

              <a
                href="https://github.com/isixe"
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center gap-4 rounded-2xl border border-border/80 bg-card/40 p-4 transition hover:border-primary/40 hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:p-5"
              >
                <span
                  class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground"
                >
                  <UserRound class="size-5" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[15px] font-medium">
                    {{ t('aboutAuthor') }}
                  </span>
                  <span class="mt-0.5 block text-[12px] text-muted-foreground"> isixe </span>
                </span>
                <ExternalLink class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </a>

              <div class="flex items-center gap-4 rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <span
                  class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground"
                >
                  <Package class="size-5" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[15px] font-medium">
                    {{ t('aboutCurrentVersion') }}
                  </span>
                  <span class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-muted-foreground">
                    <span>v{{ appVersion }}</span>
                    <template v-if="availableUpdate">
                      <ArrowRight class="size-3 text-muted-foreground" aria-hidden="true" />
                      <span class="font-medium text-primary">v{{ availableUpdate.latestVersion }}</span>
                    </template>
                  </span>
                </span>
                <div
                  v-if="isDesktop || availableUpdate"
                  class="flex shrink-0 flex-wrap items-center justify-end gap-2"
                >
                  <a
                    v-if="availableUpdate"
                    :href="availableUpdate.downloadUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    :class="buttonVariants({ variant: 'default', size: 'sm' })"
                  >
                    <Download class="size-3.5" />
                    {{ t('updateDownload') }}
                  </a>
                  <Button
                    v-if="isDesktop && !availableUpdate"
                    variant="outline"
                    size="sm"
                    :disabled="checkingUpdates"
                    @click="handleCheckUpdate"
                  >
                    <LoaderCircle v-if="checkingUpdates" class="size-3.5 animate-spin" />
                    <RefreshCw v-else class="size-3.5" />
                    {{ checkingUpdates ? t('checkingUpdate') : t('checkUpdate') }}
                  </Button>
                </div>
              </div>

              <div class="flex items-center gap-4 rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5">
                <span
                  class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground"
                >
                  <ShieldCheck class="size-5" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[15px] font-medium">
                    {{ t('aboutLicense') }}
                  </span>
                  <span class="mt-0.5 block text-[12px] text-muted-foreground"> MIT </span>
                </span>
              </div>
            </div>

            <div v-else-if="activeSection === 'related-tools'">
              <RelatedTools />
            </div>
          </div>
        </main>
      </div>
    </div>

    <div class="pointer-events-none fixed inset-x-0 top-16 z-[90] flex justify-center px-4">
      <Transition
        enter-active-class="transition duration-200 ease-out"
        enter-from-class="translate-y-2 opacity-0"
        enter-to-class="translate-y-0 opacity-100"
        leave-active-class="transition duration-150 ease-in"
        leave-from-class="opacity-100"
        leave-to-class="translate-y-1 opacity-0"
      >
        <div
          v-if="toast"
          class="flex items-center gap-2 rounded-full border border-border bg-card/95 px-4 py-2 text-[12px] shadow-2xl backdrop-blur-xl"
        >
          <CircleExclamationPoint v-if="toast.kind === 'error'" class="size-3.5 shrink-0 text-destructive" />
          <Check v-else-if="toast.kind === 'success'" class="size-3.5 shrink-0 text-success" />
          <Info v-else class="size-3.5 shrink-0 text-primary" />
          <span class="max-w-[min(80vw,28rem)] truncate">{{ toast.message }}</span>
        </div>
      </Transition>
    </div>
  </div>
</template>
