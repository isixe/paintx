<script setup lang="ts">
import { locale, t } from '@/lib/i18n';

const emit = defineEmits<{ pick: [] }>();

const asset = (name: string) => `${import.meta.env.BASE_URL}images/page/${name}`;

const roleUrl = asset('role.png');
const uploadIconUrl = asset('icon_upload.png');
const securityIconUrl = asset('icon_security.png');
const lightingIconUrl = asset('icon_lighting.png');
const colorIconUrl = asset('icon_color.png');
</script>

<template>
  <div class="relative flex h-full w-full flex-col overflow-x-hidden overflow-y-auto">
    <div class="relative flex min-h-full w-full flex-col justify-center sm:justify-start">
      <div
        class="relative mx-auto flex w-full max-w-[600px] flex-col px-4 pt-3 pb-2 sm:px-6 sm:pt-6 lg:px-0 lg:pt-8"
      >
        <div class="relative flex flex-1 flex-col">
          <div class="relative z-20 pt-5 sm:pt-[30px]">
            <h1
              class="max-w-[15ch] text-[1.75rem] leading-[1.14] font-extrabold tracking-[-0.025em] text-balance text-slate-900 sm:text-[1.75rem] lg:max-w-[64%] lg:text-[2.05rem] xl:text-[2.2rem] dark:text-slate-50"
            >
              <span class="block">{{ t('emptyHeroLine1') }}</span>
              <span class="block">
                <span class="relative inline-block text-primary">
                  {{ t('emptyHeroRestore') }}
                  <svg
                    class="absolute -bottom-1 left-0 h-2 w-[104%] overflow-visible text-primary sm:-bottom-1.5 sm:h-2.5"
                    viewBox="0 0 220 14"
                    preserveAspectRatio="none"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M4 10.5C48 4.5 130 3 217 7.5"
                      stroke="currentColor"
                      stroke-width="5"
                      stroke-linecap="round"
                    />
                  </svg>
                </span>
                <span class="ml-[0.22em]">{{ t('emptyHeroRest') }}</span>
              </span>
            </h1>
            <p
              class="mt-3.5 max-w-[34rem] space-y-1 text-[15px] leading-relaxed text-slate-600 sm:mt-3 sm:text-sm lg:max-w-[58%] dark:text-slate-300"
            >
              <span class="inline sm:block">{{ t('emptyHeroSubtitle1') }}</span>
              <span v-if="locale === 'en'" class="inline sm:hidden"> </span>
              <span class="inline sm:block">{{ t('emptyHeroSubtitle2') }}</span>
            </p>
          </div>

          <div class="relative z-20 mt-5 sm:mt-1.5">
            <img
              :src="roleUrl"
              alt=""
              draggable="false"
              class="pointer-events-none absolute right-[-2%] bottom-[calc(100%-0.4rem)] z-30 hidden w-[70%] max-w-[40rem] translate-x-[85px] translate-y-[42px] select-none lg:block"
            />

            <button
              type="button"
              class="group relative block w-full cursor-pointer rounded-[1.5rem] bg-white/80 p-1.5 text-left shadow-[0_24px_60px_-32px_rgba(23,120,88,0.55)] ring-1 ring-white/70 backdrop-blur-sm transition duration-300 outline-none hover:-translate-y-0.5 hover:bg-white/90 hover:shadow-[0_30px_70px_-32px_rgba(23,120,88,0.62)] focus-visible:ring-2 focus-visible:ring-primary/70 dark:bg-slate-900/75 dark:ring-white/10 dark:hover:bg-slate-900/85"
              @click="emit('pick')"
            >
              <span
                class="flex min-h-[11rem] w-full flex-col items-center justify-center gap-2 rounded-[1.2rem] border-2 border-dashed border-primary/55 px-5 py-6 text-center transition-colors group-hover:border-primary/80 sm:min-h-[11.5rem] sm:gap-2.5 sm:px-6 sm:py-6 dark:border-primary/40 dark:group-hover:border-primary/60"
              >
                <img
                  :src="uploadIconUrl"
                  alt=""
                  draggable="false"
                  class="size-10 shrink-0 select-none object-contain sm:size-16"
                />
                <span
                  class="block text-center text-[14px] font-medium text-slate-800 sm:text-base dark:text-slate-100"
                >
                  {{ t('emptyDropPrefix') }}
                  <span class="font-semibold text-primary">{{ t('emptyDropAction') }}</span>
                </span>
                <span class="block text-center text-[13px] text-slate-500 sm:text-sm dark:text-slate-400">
                  {{ t('emptyFormats') }}
                </span>
              </span>
            </button>
          </div>
        </div>
      </div>

      <div
        class="relative z-20 mt-6 w-full px-4 pt-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:mt-12 sm:pb-5"
      >
        <div class="grid w-full grid-cols-3 gap-x-2 sm:flex sm:items-center sm:justify-center sm:gap-0">
          <div
            class="flex min-w-0 flex-col items-center gap-1.5 text-center sm:flex-row sm:items-center sm:gap-3 sm:px-5 sm:text-left lg:px-7"
          >
            <img
              :src="securityIconUrl"
              alt=""
              draggable="false"
              class="size-8 shrink-0 select-none object-contain sm:size-11"
            />
            <div class="min-w-0">
              <p
                class="text-[13px] leading-tight font-semibold text-slate-800 sm:text-[15px] dark:text-slate-100"
              >
                {{ t('emptyFeatureLocalTitle') }}
              </p>
              <p class="mt-0.5 text-[11px] leading-snug text-slate-500 sm:text-[13px] dark:text-slate-400">
                {{ t('emptyFeatureLocalDesc') }}
              </p>
            </div>
          </div>

          <span class="hidden h-11 w-px bg-slate-300/70 sm:block dark:bg-white/15" aria-hidden="true" />

          <div
            class="flex min-w-0 flex-col items-center gap-1.5 text-center sm:flex-row sm:items-center sm:gap-3 sm:px-5 sm:text-left lg:px-7"
          >
            <img
              :src="lightingIconUrl"
              alt=""
              draggable="false"
              class="size-8 shrink-0 select-none object-contain sm:size-11"
            />
            <div class="min-w-0">
              <p
                class="text-[13px] leading-tight font-semibold text-slate-800 sm:text-[15px] dark:text-slate-100"
              >
                {{ t('emptyFeatureWasmTitle') }}
              </p>
              <p class="mt-0.5 text-[11px] leading-snug text-slate-500 sm:text-[13px] dark:text-slate-400">
                {{ t('emptyFeatureWasmDesc') }}
              </p>
            </div>
          </div>

          <span class="hidden h-11 w-px bg-slate-300/70 sm:block dark:bg-white/15" aria-hidden="true" />

          <div
            class="flex min-w-0 flex-col items-center gap-1.5 text-center sm:flex-row sm:items-center sm:gap-3 sm:px-5 sm:text-left lg:px-7"
          >
            <img
              :src="colorIconUrl"
              alt=""
              draggable="false"
              class="size-8 shrink-0 select-none object-contain sm:size-11"
            />
            <div class="min-w-0">
              <p
                class="text-[13px] leading-tight font-semibold text-slate-800 sm:text-[15px] dark:text-slate-100"
              >
                {{ t('emptyFeatureExportTitle') }}
              </p>
              <p class="mt-0.5 text-[11px] leading-snug text-slate-500 sm:text-[13px] dark:text-slate-400">
                {{ t('emptyFeatureExportDesc') }}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
