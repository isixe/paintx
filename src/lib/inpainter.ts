import { ORT_ASSET_BASE, type ModelTensors } from './config';
import { getLocale, t } from './i18n';
import { ensureOrtServiceWorker } from './ort-sw';

export type InferenceProvider = 'webgpu' | 'wasm';

interface WorkerReady {
  type: 'ready';
  inputName: string;
  outputName: string;
  threads: number;
  isolated: boolean;
  provider: InferenceProvider;
}

interface WorkerProvider {
  type: 'provider';
  provider: InferenceProvider;
}

interface WorkerResult {
  type: 'result';
  id: number;
  data: ArrayBuffer;
  /** SLBR only: binary watermark mask (1 = watermark) at model resolution. */
  mask?: ArrayBuffer;
  ms: number;
}

interface WorkerError {
  type: 'error';
  id?: number;
  message: string;
  stack?: string;
}

type WorkerMessage = WorkerReady | WorkerProvider | WorkerResult | WorkerError;

export function detectThreads(): number {
  if (typeof navigator === 'undefined') return 1;
  if (typeof crossOriginIsolated === 'undefined' || !crossOriginIsolated) return 1;
  const cores = navigator.hardwareConcurrency || 4;
  return Math.max(1, Math.min(8, cores - 1));
}

export class Inpainter {
  private worker: Worker | null = null;
  private nextId = 1;
  private ready = false;
  private info: { threads: number; isolated: boolean; provider: InferenceProvider } = {
    threads: 1,
    isolated: false,
    provider: 'wasm',
  };
  private pending = new Map<
    number,
    {
      resolve: (value: {
        data: Uint8ClampedArray<ArrayBuffer>;
        ms: number;
        mask?: Uint8Array<ArrayBuffer>;
      }) => void;
      reject: (error: Error) => void;
    }
  >();
  private initWaiter: {
    resolve: () => void;
    reject: (error: Error) => void;
  } | null = null;

  get isReady() {
    return this.ready;
  }

  get threadCount() {
    return this.info.threads;
  }

  get isolated() {
    return this.info.isolated;
  }

  /** Execution provider actually in use after GPU fallback handling. */
  get provider() {
    return this.info.provider;
  }

  init(model: ArrayBuffer, options: { gpu?: boolean; threads?: number } = {}): Promise<void> {
    this.dispose();
    this.ready = false;

    const worker = new Worker(new URL('../workers/inpaint.worker.ts', import.meta.url), {
      type: 'module',
      name: 'lama-inpainter',
    });
    this.worker = worker;

    const threads = options.threads ?? detectThreads();

    const readyPromise = new Promise<void>((resolve, reject) => {
      this.initWaiter = { resolve, reject };
    });

    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.type === 'ready') {
        this.ready = true;
        this.info = {
          threads: message.threads,
          isolated: message.isolated,
          provider: message.provider,
        };
        this.initWaiter?.resolve();
        this.initWaiter = null;
        return;
      }
      if (message.type === 'provider') {
        this.info = { ...this.info, provider: message.provider };
        return;
      }
      if (message.type === 'result') {
        const pending = this.pending.get(message.id);
        if (pending) {
          this.pending.delete(message.id);
          pending.resolve({
            data: new Uint8ClampedArray(message.data),
            ms: message.ms,
            mask: message.mask ? new Uint8Array(message.mask) : undefined,
          });
        }
        return;
      }
      if (message.type === 'error') {
        const error = new Error(message.message);
        if (message.stack) error.stack = message.stack;
        if (message.id !== undefined) {
          const pending = this.pending.get(message.id);
          if (pending) {
            this.pending.delete(message.id);
            pending.reject(error);
          }
        } else {
          this.initWaiter?.reject(error);
          this.initWaiter = null;
          this.failAll(error);
        }
      }
    };

    worker.onerror = (event) => {
      const detail = event.filename
        ? `${event.message || t('errWorkerStart')} (${event.filename}:${event.lineno}:${event.colno})`
        : event.message || t('errWorkerStart');
      const error = new Error(detail);
      this.initWaiter?.reject(error);
      this.initWaiter = null;
      this.failAll(error);
    };

    void this.startWorker(worker, model, threads, options).catch((error: unknown) => {
      this.initWaiter?.reject(error instanceof Error ? error : new Error(String(error)));
      this.initWaiter = null;
    });

    return readyPromise;
  }

  private async startWorker(
    worker: Worker,
    model: ArrayBuffer,
    threads: number,
    options: { gpu?: boolean },
  ): Promise<void> {
    // Wait so the service worker intercepts the ORT WASM fetches on hosts that
    // need it; resolves immediately where it is not used.
    await ensureOrtServiceWorker();
    worker.postMessage(
      {
        type: 'init',
        model,
        wasmPaths: new URL(ORT_ASSET_BASE, location.origin).href,
        numThreads: threads,
        locale: getLocale(),
        gpu: options.gpu === true,
      },
      [model],
    );
  }

  run(
    tensors: ModelTensors,
    size: number,
  ): Promise<{ data: Uint8ClampedArray<ArrayBuffer>; ms: number; mask?: Uint8Array<ArrayBuffer> }> {
    if (!this.worker || !this.ready) {
      return Promise.reject(new Error(t('errInferenceNotReady')));
    }
    const id = this.nextId++;
    const promise = new Promise<{
      data: Uint8ClampedArray<ArrayBuffer>;
      ms: number;
      mask?: Uint8Array<ArrayBuffer>;
    }>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });

    const transfer: Transferable[] = [];
    let message: Record<string, unknown>;
    if (tensors.kind === 'lama-packed') {
      transfer.push(tensors.input.buffer);
      message = { type: 'run', id, kind: tensors.kind, size, image: tensors.input.buffer };
    } else if (tensors.kind === 'slbr-image') {
      transfer.push(tensors.image.buffer);
      message = { type: 'run', id, kind: tensors.kind, size, image: tensors.image.buffer };
    } else {
      transfer.push(tensors.image.buffer, tensors.mask.buffer);
      message = {
        type: 'run',
        id,
        kind: tensors.kind,
        size,
        image: tensors.image.buffer,
        mask: tensors.mask.buffer,
      };
    }

    this.worker.postMessage(message, transfer);
    return promise;
  }

  private failAll(error: Error) {
    for (const [, pending] of this.pending) {
      pending.reject(error);
    }
    this.pending.clear();
  }

  dispose() {
    const error = new Error(t('errInferenceDisposed'));
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.initWaiter?.reject(error);
    this.initWaiter = null;
    this.failAll(error);
  }
}
