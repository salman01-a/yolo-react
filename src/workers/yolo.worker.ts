import * as ort from 'onnxruntime-web/wasm'
import { YOLO_CLASSES, type Detection } from '../types'

const YOLO_INPUT_SIZE = 640
const MODEL_URL = '/models/best.onnx'
const MIN_STORE_CONFIDENCE = 0.05
const NMS_IOU_THRESHOLD = 0.45
const MAX_DETECTIONS = 50

export interface LetterboxTransform {
  scale: number
  padX: number
  padY: number
}

export type YoloWorkerRequest =
  | { id: number; type: 'init' }
  | {
      id: number
      type: 'detect'
      rgbaBuffer: ArrayBuffer
      srcWidth: number
      srcHeight: number
      transform: LetterboxTransform
    }

export type YoloWorkerResponse =
  | {
      id: number
      type: 'init-ok'
      inputName: string
      outputName: string
      loadMs: number
    }
  | {
      id: number
      type: 'detect-ok'
      detections: Detection[]
      inferenceMs: number
    }
  | {
      id: number
      type: 'error'
      message: string
    }

interface LoadedSession {
  session: ort.InferenceSession
  inputName: string
  outputName: string
  loadMs: number
}

let sessionPromise: Promise<LoadedSession> | null = null
const floatBuffer = new Float32Array(3 * YOLO_INPUT_SIZE * YOLO_INPUT_SIZE)

function ensureSession(): Promise<LoadedSession> {
  if (sessionPromise) return sessionPromise

  sessionPromise = (async () => {
    const start = performance.now()
    ort.env.wasm.wasmPaths = '/ort/'
    ort.env.wasm.numThreads = 1

    const session = await ort.InferenceSession.create(MODEL_URL, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    })

    const inputName = session.inputNames[0] ?? 'images'
    const outputName = session.outputNames[0] ?? 'output0'
    const loadMs = Math.round(performance.now() - start)
    return { session, inputName, outputName, loadMs }
  })().catch((err: unknown) => {
    sessionPromise = null
    throw err
  })

  return sessionPromise
}

function computeIoU(a: Detection, b: Detection): number {
  const interX1 = Math.max(a.x1, b.x1)
  const interY1 = Math.max(a.y1, b.y1)
  const interX2 = Math.min(a.x2, b.x2)
  const interY2 = Math.min(a.y2, b.y2)

  const interWidth = Math.max(0, interX2 - interX1)
  const interHeight = Math.max(0, interY2 - interY1)
  const interArea = interWidth * interHeight
  if (interArea <= 0) return 0

  const areaA = a.width * a.height
  const areaB = b.width * b.height
  const unionArea = areaA + areaB - interArea
  return unionArea > 0 ? interArea / unionArea : 0
}

function applyNms(candidates: Detection[], iouThreshold: number): Detection[] {
  const sorted = [...candidates].sort((a, b) => b.confidence - a.confidence)
  const kept: Detection[] = []

  for (const box of sorted) {
    let suppressed = false
    for (const existing of kept) {
      if (
        existing.classId === box.classId &&
        computeIoU(existing, box) > iouThreshold
      ) {
        suppressed = true
        break
      }
    }
    if (!suppressed) {
      kept.push(box)
      if (kept.length >= MAX_DETECTIONS) break
    }
  }

  return kept
}

function parseYoloOutput(
  outputTensor: ort.Tensor,
  srcWidth: number,
  srcHeight: number,
  transform: LetterboxTransform,
): Detection[] {
  const data = outputTensor.data as Float32Array
  const dims = outputTensor.dims
  if (dims.length !== 3) {
    throw new Error(`Unexpected YOLO output tensor shape: [${dims.join(', ')}]`)
  }

  const numAttrs = dims[1]
  const numAnchors = dims[2]
  const numClasses = numAttrs - 4
  if (numClasses <= 0) {
    return []
  }

  const candidates: Detection[] = []

  for (let i = 0; i < numAnchors; i += 1) {
    let bestClassId = 0
    let bestConfidence = 0

    for (let c = 0; c < numClasses; c += 1) {
      const score = data[(4 + c) * numAnchors + i]
      if (score > bestConfidence) {
        bestConfidence = score
        bestClassId = c
      }
    }

    if (bestConfidence < MIN_STORE_CONFIDENCE) {
      continue
    }

    const rawCx = data[i]
    const rawCy = data[numAnchors + i]
    const rawW = data[2 * numAnchors + i]
    const rawH = data[3 * numAnchors + i]

    const x1 = Math.max(
      0,
      Math.min(srcWidth, (rawCx - rawW / 2 - transform.padX) / transform.scale),
    )
    const y1 = Math.max(
      0,
      Math.min(srcHeight, (rawCy - rawH / 2 - transform.padY) / transform.scale),
    )
    const x2 = Math.max(
      0,
      Math.min(srcWidth, (rawCx + rawW / 2 - transform.padX) / transform.scale),
    )
    const y2 = Math.max(
      0,
      Math.min(srcHeight, (rawCy + rawH / 2 - transform.padY) / transform.scale),
    )

    const width = x2 - x1
    const height = y2 - y1
    if (width < 2 || height < 2) {
      continue
    }

    const className =
      YOLO_CLASSES.find((item) => item.id === bestClassId)?.name ??
      `class_${bestClassId}`

    candidates.push({
      x1,
      y1,
      x2,
      y2,
      cx: (x1 + x2) / 2,
      cy: (y1 + y2) / 2,
      width,
      height,
      confidence: bestConfidence,
      classId: bestClassId,
      className,
    })
  }

  return applyNms(candidates, NMS_IOU_THRESHOLD)
}

self.onmessage = async (event: MessageEvent<YoloWorkerRequest>) => {
  const msg = event.data

  try {
    if (msg.type === 'init') {
      const loaded = await ensureSession()
      const reply: YoloWorkerResponse = {
        id: msg.id,
        type: 'init-ok',
        inputName: loaded.inputName,
        outputName: loaded.outputName,
        loadMs: loaded.loadMs,
      }
      self.postMessage(reply)
      return
    }

    if (msg.type === 'detect') {
      const { session, inputName, outputName } = await ensureSession()
      const start = performance.now()

      const rgba = new Uint8ClampedArray(msg.rgbaBuffer)
      const planeSize = YOLO_INPUT_SIZE * YOLO_INPUT_SIZE
      for (let i = 0; i < planeSize; i += 1) {
        const p = i * 4
        floatBuffer[i] = rgba[p] / 255
        floatBuffer[planeSize + i] = rgba[p + 1] / 255
        floatBuffer[planeSize * 2 + i] = rgba[p + 2] / 255
      }

      const inputTensor = new ort.Tensor('float32', floatBuffer, [
        1,
        3,
        YOLO_INPUT_SIZE,
        YOLO_INPUT_SIZE,
      ])

      const results = await session.run({ [inputName]: inputTensor })
      const outputTensor = results[outputName]
      if (!outputTensor) {
        throw new Error(`Model output "${outputName}" was not returned.`)
      }

      let detections: Detection[]
      try {
        detections = parseYoloOutput(
          outputTensor,
          msg.srcWidth,
          msg.srcHeight,
          msg.transform,
        )
      } finally {
        outputTensor.dispose()
      }

      const inferenceMs = Math.round(performance.now() - start)
      const reply: YoloWorkerResponse = {
        id: msg.id,
        type: 'detect-ok',
        detections,
        inferenceMs,
      }
      self.postMessage(reply)
    }
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : 'YOLO Web Worker inference error.'
    const reply: YoloWorkerResponse = {
      id: msg.id,
      type: 'error',
      message,
    }
    self.postMessage(reply)
  }
}
