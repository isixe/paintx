<script setup lang="ts">
import { t } from '@/lib/i18n';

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
    <div class="relative flex min-h-full w-full flex-col">
      <div
        class="relative mx-auto flex w-full max-w-[600px] flex-1 flex-col px-4 pt-4 pb-4 sm:px-6 sm:pt-6 lg:px-0 lg:pt-8"
      >
        <div class="relative flex flex-1 flex-col">
          <div class="relative z-20 pt-[30px]">
            <h1
              class="max-w-[15ch] text-[1.3rem] leading-[1.14] font-extrabold tracking-[-0.025em] text-balance text-slate-900 sm:text-[1.75rem] lg:max-w-[64%] lg:text-[2.05rem] xl:text-[2.2rem] dark:text-slate-50"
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
              class="mt-5 max-w-[34rem] space-y-1 text-xs leading-relaxed text-slate-600 sm:text-sm lg:max-w-[58%] dark:text-slate-300"
            >
              <span class="block">{{ t('emptyHeroSubtitle1') }}</span>
              <span class="block">{{ t('emptyHeroSubtitle2') }}</span>
            </p>
          </div>

          <div class="relative z-20 mt-6 sm:mt-10">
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
                class="flex min-h-[10rem] w-full flex-col items-center justify-center gap-2.5 rounded-[1.2rem] border-2 border-dashed border-primary/55 px-6 py-6 text-center transition-colors group-hover:border-primary/80 sm:min-h-[11.5rem] dark:border-primary/40 dark:group-hover:border-primary/60"
              >
                <img
                  :src="uploadIconUrl"
                  alt=""
                  draggable="false"
                  class="size-11 shrink-0 select-none object-contain sm:size-16"
                />
                <span
                  class="block text-center text-[15px] font-medium text-slate-800 sm:text-lg dark:text-slate-100"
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
        class="relative z-20 mt-auto flex w-full flex-col items-center gap-4 px-4 pt-9 pb-3 sm:flex-row sm:justify-center sm:gap-0 sm:pt-10 sm:pb-5"
      >
        <div class="flex items-center gap-3 sm:px-5 lg:px-7">
          <img
            :src="securityIconUrl"
            alt=""
            draggable="false"
            class="size-10 shrink-0 select-none object-contain sm:size-11"
          />
          <div class="text-left">
            <p class="text-sm font-semibold text-slate-800 sm:text-[15px] dark:text-slate-100">
              {{ t('emptyFeatureLocalTitle') }}
            </p>
            <p class="mt-0.5 text-xs text-slate-500 sm:text-[13px] dark:text-slate-400">
              {{ t('emptyFeatureLocalDesc') }}
            </p>
          </div>
        </div>

        <span class="hidden h-11 w-px bg-slate-300/70 sm:block dark:bg-white/15" aria-hidden="true" />

        <div class="flex items-center gap-3 sm:px-5 lg:px-7">
          <img
            :src="lightingIconUrl"
            alt=""
            draggable="false"
            class="size-10 shrink-0 select-none object-contain sm:size-11"
          />
          <div class="text-left">
            <p class="text-sm font-semibold text-slate-800 sm:text-[15px] dark:text-slate-100">
              {{ t('emptyFeatureWasmTitle') }}
            </p>
            <p class="mt-0.5 text-xs text-slate-500 sm:text-[13px] dark:text-slate-400">
              {{ t('emptyFeatureWasmDesc') }}
            </p>
          </div>
        </div>

        <span class="hidden h-11 w-px bg-slate-300/70 sm:block dark:bg-white/15" aria-hidden="true" />

        <div class="flex items-center gap-3 sm:px-5 lg:px-7">
          <img
            :src="colorIconUrl"
            alt=""
            draggable="false"
            class="size-10 shrink-0 select-none object-contain sm:size-11"
          />
          <div class="text-left">
            <p class="text-sm font-semibold text-slate-800 sm:text-[15px] dark:text-slate-100">
              {{ t('emptyFeatureExportTitle') }}
            </p>
            <p class="mt-0.5 text-xs text-slate-500 sm:text-[13px] dark:text-slate-400">
              {{ t('emptyFeatureExportDesc') }}
            </p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
