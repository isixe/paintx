import * as ort from 'onnxruntime-web/webgpu';
import { floatOutputToRgba, uint8OutputToRgba } from '../lib/mask';
import type { InferenceProvider } from '../lib/inpainter';
import type { ModelInputKind } from '../lib/config';
import { translateMessage, type Locale } from '../locales/messages';

interface InitMessage {
  type: 'init';
  model: ArrayBuffer;
  wasmPaths: string;
  numThreads: number;
  locale: Locale;
  gpu: boolean;
}

interface RunMessage {
  type: 'run';
  id: number;
  kind: ModelInputKind;
  size: number;
  image: ArrayBuffer;
  mask?: ArrayBuffer;
}

type InboundMessage = InitMessage | RunMessage;

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<InboundMessage>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

let session: ort.InferenceSession | null = null;
let provider: InferenceProvider = 'wasm';
let locale: Locale = 'zh';
let inputName = 'input';
let imageName = 'image';
let maskName = 'mask';
let outputName = 'output';
/** All output names; SLBR exports expose the restored image plus the mask. */
let outputNames: string[] = [];
/** Model bytes kept only while a WebGPU session is live, so a mid-run GPU failure can rebuild on CPU. */
let modelBytes: ArrayBuffer | null = null;
let cpuRebuild: Promise<void> | null = null;

function webgpuAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

async function createSession(model: ArrayBuffer, gpu: boolean) {
  if (gpu && webgpuAvailable()) {
    try {
      const created = await ort.InferenceSession.create(model, {
        executionProviders: ['webgpu'],
        graphOptimizationLevel: 'all',
      });
      return { session: created, provider: 'webgpu' as const };
    } catch (error) {
      console.warn(translateMessage(locale, 'warnGpuFallback'), error);
      try {
        const created = await ort.InferenceSession.create(model, {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all',
        });
        return { session: created, provider: 'wasm' as const };
      } catch {
        // A cached wasm init failure hides the root cause; report the original GPU error.
        throw error instanceof Error ? error : new Error(String(error));
      }
    }
  }
  const created = await ort.InferenceSession.create(model, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return { session: created, provider: 'wasm' as const };
}

async function handleInit(message: InitMessage) {
  locale = message.locale;
  ort.env.wasm.wasmPaths = message.wasmPaths;
  ort.env.wasm.numThreads = Math.max(1, message.numThreads);
  ort.env.wasm.simd = true;
  ort.env.wasm.proxy = false;
  ort.env.logLevel = 'error';

  modelBytes = message.model;
  const created = await createSession(message.model, message.gpu);
  session = created.session;
  provider = created.provider;
  if (provider === 'wasm') modelBytes = null;

  inputName = session.inputNames[0] ?? 'input';
  outputNames = [...session.outputNames];
  outputName = outputNames[0] ?? 'output';

  // Multi-input exports take separate image/mask tensors; resolve their
  // names once from the session (the mask tensor is the one named "mask").
  const names = session.inputNames;
  maskName = names.find((name) => /mask/i.test(name)) ?? names[1] ?? 'mask';
  imageName = names.find((name) => name !== maskName) ?? names[0] ?? 'image';

  scope.postMessage({
    type: 'ready',
    inputName,
    outputName,
    threads: message.numThreads,
    isolated: typeof crossOriginIsolated !== 'undefined' ? crossOriginIsolated : false,
    provider,
  });
}

/** Rebuild the session on multithreaded CPU; runs at most once per GPU failure. */
function fallbackToCpu(): Promise<void> {
  cpuRebuild ??= (async () => {
    if (!modelBytes) throw new Error(translateMessage(locale, 'workerModelNotInitialized'));
    const previous = session;
    const created = await createSession(modelBytes, false);
    session = created.session;
    provider = created.provider;
    modelBytes = null;
    try {
      previous?.release();
    } catch {
      // releasing a broken GPU session is best effort
    }
    scope.postMessage({ type: 'provider', provider });
  })().catch((error) => {
    cpuRebuild = null;
    throw error;
  });
  return cpuRebuild;
}

function buildFeeds(message: RunMessage): Record<string, ort.Tensor> {
  const size = message.size;
  if (message.kind === 'lama-packed') {
    const tensor = new ort.Tensor('float32', new Float32Array(message.image), [1, 4, size, size]);
    return { [inputName]: tensor };
  }
  if (message.kind === 'slbr-image') {
    // SLBR takes the image tensor alone; the watermark mask is predicted by
    // the model and returned alongside the restored background.
    return {
      [inputName]: new ort.Tensor('float32', new Float32Array(message.image), [1, 3, size, size]),
    };
  }
  if (!message.mask) throw new Error(translateMessage(locale, 'workerModelNotInitialized'));
  if (message.kind === 'image-mask-f32') {
    return {
      [imageName]: new ort.Tensor('float32', new Float32Array(message.image), [1, 3, size, size]),
      [maskName]: new ort.Tensor('float32', new Float32Array(message.mask), [1, 1, size, size]),
    };
  }
  return {
    [imageName]: new ort.Tensor('uint8', new Uint8Array(message.image), [1, 3, size, size]),
    [maskName]: new ort.Tensor('uint8', new Uint8Array(message.mask), [1, 1, size, size]),
  };
}

/**
 * Runs the SLBR export: the image output ([1, 3, size, size] float32 in
 * [0, 1]) becomes the restored background patch and the mask output
 * ([1, 1, size, size] float32) is thresholded into a binary watermark mask.
 */
async function runSlbrOnce(message: RunMessage, outputs: Record<string, ort.Tensor>, elapsed: number) {
  const size = message.size;
  const area = size * size;

  const imageOutputName = outputNames.find((name) => !/mask|seg/i.test(name)) ?? outputNames[0];
  const maskOutputName = outputNames.find((name) => /mask|seg/i.test(name)) ?? outputNames[1];

  const imageValues = outputs[imageOutputName]?.data;
  if (!(imageValues instanceof Float32Array) || imageValues.length < area * 3) {
    throw new Error(translateMessage(locale, 'workerUnsupportedOutput'));
  }
  const maskValues = outputs[maskOutputName]?.data;
  if (!(maskValues instanceof Float32Array) || maskValues.length < area) {
    throw new Error(translateMessage(locale, 'workerUnsupportedOutput'));
  }

  const rgba = floatOutputToRgba(imageValues, size);
  const mask = new Uint8Array(area);
  for (let i = 0; i < area; i += 1) {
    mask[i] = maskValues[i] >= 0.5 ? 1 : 0;
  }

  scope.postMessage({ type: 'result', id: message.id, data: rgba.buffer, mask: mask.buffer, ms: elapsed }, [
    rgba.buffer,
    mask.buffer,
  ]);
}

async function runOnce(message: RunMessage) {
  if (!session) throw new Error(translateMessage(locale, 'workerModelNotInitialized'));

  const size = message.size;
  const started = performance.now();
  const outputs = await session.run(buildFeeds(message));
  const elapsed = performance.now() - started;

  if (message.kind === 'slbr-image') {
    await runSlbrOnce(message, outputs, elapsed);
    return;
  }

  const output = outputs[outputName];
  const values = output?.data;
  const area = size * size;
  if (values instanceof Uint8Array && values.length >= area * 3) {
    const rgba = uint8OutputToRgba(values, size);
    scope.postMessage({ type: 'result', id: message.id, data: rgba.buffer, ms: elapsed }, [rgba.buffer]);
    return;
  }
  if (values instanceof Float32Array && values.length >= area * 3) {
    const rgba = floatOutputToRgba(values, size);
    scope.postMessage({ type: 'result', id: message.id, data: rgba.buffer, ms: elapsed }, [rgba.buffer]);
    return;
  }
  throw new Error(
    values
      ? translateMessage(locale, 'workerUnexpectedOutputSize', {
          expected: area * 3,
          actual: values.length,
        })
      : translateMessage(locale, 'workerUnsupportedOutput'),
  );
}

async function handleRun(message: RunMessage) {
  try {
    await runOnce(message);
  } catch (error) {
    if (provider !== 'webgpu' || !modelBytes) throw error;
    console.warn(translateMessage(locale, 'warnGpuFallback'), error);
    try {
      await fallbackToCpu();
    } catch {
      throw error;
    }
    await runOnce(message);
  }
}

scope.onmessage = (event) => {
  const message = event.data;
  const id = message.type === 'run' ? message.id : undefined;

  const task =
    message.type === 'init'
      ? handleInit(message)
      : message.type === 'run'
        ? handleRun(message)
        : Promise.reject(new Error(translateMessage(locale, 'workerUnknownMessage')));

  task.catch((error: unknown) => {
    scope.postMessage({
      type: 'error',
      id,
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
  });
};
