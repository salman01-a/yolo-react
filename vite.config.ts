import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const ORT_DIST_DIR = path.resolve('node_modules/onnxruntime-web/dist')
const ORT_FILES = [
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.mjs',
]

function ortWasmPlugin(): Plugin {
  return {
    name: 'serve-ort-wasm',
    configureServer(server) {
      server.middlewares.use('/ort', (req, res, next) => {
        const cleanName = (req.url ?? '').split('?')[0].replace(/^\/+/, '')
        if (!cleanName || cleanName.includes('..') || cleanName.includes('/')) {
          next()
          return
        }
        const filePath = path.join(ORT_DIST_DIR, cleanName)
        if (!fs.existsSync(filePath)) {
          next()
          return
        }
        if (cleanName.endsWith('.wasm')) {
          res.setHeader('Content-Type', 'application/wasm')
        } else if (cleanName.endsWith('.mjs') || cleanName.endsWith('.js')) {
          res.setHeader('Content-Type', 'application/javascript')
        }
        fs.createReadStream(filePath).pipe(res)
      })
    },
    writeBundle(options) {
      const outDir = options.dir ?? path.resolve('dist')
      const targetDir = path.join(outDir, 'ort')
      fs.mkdirSync(targetDir, { recursive: true })
      for (const fileName of ORT_FILES) {
        const src = path.join(ORT_DIST_DIR, fileName)
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(targetDir, fileName))
        }
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), ortWasmPlugin()],
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
})
