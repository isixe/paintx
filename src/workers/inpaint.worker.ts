import * as ort from 'onnxruntime-web/wasm';
import { floatOutputToRgba } from '../lib/mask';
import { translateMessage, type Locale } from '../locales/messages';

interface InitMessage {
  type: 'init';
  model: ArrayBuffer;
  wasmPaths: string;
  numThreads: number;
  locale: Locale;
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
let locale: Locale = 'zh';
let inputName = 'input';
let outputName = 'output';

async function handleInit(message: InitMessage) {
  locale = message.locale;
  ort.env.wasm.wasmPaths = message.wasmPaths;
  ort.env.wasm.numThreads = Math.max(1, message.numThreads);
  ort.env.wasm.simd = true;
  ort.env.wasm.proxy = false;
  ort.env.logLevel = 'error';

  session = await ort.InferenceSession.create(message.model, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });

  inputName = session.inputNames[0] ?? 'input';
  outputName = session.outputNames[0] ?? 'output';

  scope.postMessage({
    type: 'ready',
    inputName,
    outputName,
    threads: message.numThreads,
    isolated: typeof crossOriginIsolated !== 'undefined' ? crossOriginIsolated : false,
  });
}

async function handleRun(message: RunMessage) {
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
