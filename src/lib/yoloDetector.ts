import type { Detection } from '../types'
import type {
  LetterboxTransform,
  YoloWorkerRequest,
  YoloWorkerResponse,
} from '../workers/yolo.worker'

export const YOLO_INPUT_SIZE = 640

export interface LoadedModelInfo {
  inputName: string
  outputName: string
  loadMs: number
  runtime: 'worker-wasm'
}

interface PendingJob {
  resolve: (value: YoloWorkerResponse) => void
  reject: (reason: Error) => void
}

let workerInstance: Worker | null = null
let modelPromise: Promise<LoadedModelInfo> | null = null
let nextRequestId = 1
const pendingJobs = new Map<number, PendingJob>()

let preprocessCanvas: HTMLCanvasElement | null = null
let preprocessCtx: CanvasRenderingContext2D | null = null

function getPreprocessContext(): CanvasRenderingContext2D {
  if (!preprocessCanvas) {
    preprocessCanvas = document.createElement('canvas')
    preprocessCanvas.width = YOLO_INPUT_SIZE
    preprocessCanvas.height = YOLO_INPUT_SIZE
    preprocessCtx = preprocessCanvas.getContext('2d', {
      willReadFrequently: true,
    })
  }
  if (!preprocessCtx) {
    throw new Error('Could not initialize 2D canvas context for YOLO preprocessing.')
  }
  return preprocessCtx
}

function getOrCreateWorker(): Worker {
  if (workerInstance) return workerInstance

  const worker = new Worker(
    new URL('../workers/yolo.worker.ts', import.meta.url),
    { type: 'module' },
  )

  worker.onmessage = (event: MessageEvent<YoloWorkerResponse>) => {
    const reply = event.data
    const job = pendingJobs.get(reply.id)
    if (!job) return
    pendingJobs.delete(reply.id)

    if (reply.type === 'error') {
      job.reject(new Error(reply.message))
      return
    }
    job.resolve(reply)
  }

  worker.onerror = (event: ErrorEvent) => {
    const err = new Error(event.message || 'YOLO Web Worker crashed.')
    for (const [, job] of pendingJobs) {
      job.reject(err)
    }
    pendingJobs.clear()
  }

  workerInstance = worker
  return worker
}

function sendWorkerRequest(
  request: YoloWorkerRequest,
  transfer: Transferable[] = [],
): Promise<YoloWorkerResponse> {
  const worker = getOrCreateWorker()
  return new Promise((resolve, reject) => {
    pendingJobs.set(request.id, { resolve, reject })
    worker.postMessage(request, transfer)
  })
}

export function resetYoloModelCache() {
  modelPromise = null
  if (workerInstance) {
    workerInstance.terminate()
    workerInstance = null
  }
  pendingJobs.clear()
}

export function loadYoloModel(): Promise<LoadedModelInfo> {
  if (modelPromise) return modelPromise

  const id = nextRequestId
  nextRequestId += 1

  modelPromise = sendWorkerRequest({ id, type: 'init' })
    .then((reply) => {
      if (reply.type !== 'init-ok') {
        throw new Error('Unexpected worker response while loading best.onnx.')
      }
      return {
        inputName: reply.inputName,
        outputName: reply.outputName,
        loadMs: reply.loadMs,
        runtime: 'worker-wasm' as const,
      }
    })
    .catch((err: unknown) => {
      modelPromise = null
      throw err
    })

  return modelPromise
}

function captureLetterboxRgba(video: HTMLVideoElement): {
  rgbaBuffer: ArrayBuffer
  transform: LetterboxTransform
} {
  const srcWidth = video.videoWidth
  const srcHeight = video.videoHeight
  if (!srcWidth || !srcHeight) {
    throw new Error('Video frame has zero dimensions.')
  }

  const ctx = getPreprocessContext()
  const scale = Math.min(YOLO_INPUT_SIZE / srcWidth, YOLO_INPUT_SIZE / srcHeight)
  const scaledWidth = Math.round(srcWidth * scale)
  const scaledHeight = Math.round(srcHeight * scale)
  const padX = Math.floor((YOLO_INPUT_SIZE - scaledWidth) / 2)
  const padY = Math.floor((YOLO_INPUT_SIZE - scaledHeight) / 2)

  ctx.fillStyle = 'rgb(114, 114, 114)'
  ctx.fillRect(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE)
  ctx.drawImage(video, padX, padY, scaledWidth, scaledHeight)

  const imageData = ctx.getImageData(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE)
  // Copy into a dedicated ArrayBuffer so it transfers cleanly to the worker with zero main-thread lock
  const copy = new Uint8ClampedArray(imageData.data)

  return {
    rgbaBuffer: copy.buffer,
    transform: { scale, padX, padY },
  }
}

export async function detectVideoFrame(
  video: HTMLVideoElement,
): Promise<{ detections: Detection[]; inferenceMs: number }> {
  await loadYoloModel()
  const { rgbaBuffer, transform } = captureLetterboxRgba(video)

  const id = nextRequestId
  nextRequestId += 1

  const reply = await sendWorkerRequest(
    {
      id,
      type: 'detect',
      rgbaBuffer,
      srcWidth: video.videoWidth,
      srcHeight: video.videoHeight,
      transform,
    },
    [rgbaBuffer],
  )

  if (reply.type !== 'detect-ok') {
    throw new Error('Unexpected worker response during frame detection.')
  }

  return {
    detections: reply.detections,
    inferenceMs: reply.inferenceMs,
  }
}
