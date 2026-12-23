import * as ort from 'onnxruntime-web/webgpu';
import { floatOutputToRgba } from '../lib/mask';
import type { InferenceProvider } from '../lib/inpainter';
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
  input: ArrayBuffer;
  size: number;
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
let outputName = 'output';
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
  outputName = session.outputNames[0] ?? 'output';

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

async function runOnce(message: RunMessage) {
  if (!session) throw new Error(translateMessage(locale, 'workerModelNotInitialized'));

  const size = message.size;
  const tensor = new ort.Tensor('float32', new Float32Array(message.input), [1, 4, size, size]);
  const started = performance.now();
  const outputs = await session.run({ [inputName]: tensor });
  const elapsed = performance.now() - started;

  const output = outputs[outputName];
  const values = output?.data;
  if (!values || !(values instanceof Float32Array)) {
    throw new Error(translateMessage(locale, 'workerUnsupportedOutput'));
  }
  const area = size * size;
  if (values.length < area * 3) {
    throw new Error(
      translateMessage(locale, 'workerUnexpectedOutputSize', {
        expected: area * 3,
        actual: values.length,
      }),
    );
  }

  const rgba = floatOutputToRgba(values, size);
  scope.postMessage({ type: 'result', id: message.id, data: rgba.buffer, ms: elapsed }, [rgba.buffer]);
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
