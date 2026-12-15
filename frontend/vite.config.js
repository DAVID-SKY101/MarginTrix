import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const frontendRoot = dirname(fileURLToPath(import.meta.url))

function findPython() {
  const localAppData = process.env.LOCALAPPDATA
  const windowsPython = localAppData
    ? join(localAppData, 'Programs', 'Python', 'Python312', 'python.exe')
    : ''

  if (windowsPython && existsSync(windowsPython)) return windowsPython
  return process.platform === 'win32' ? 'python.exe' : 'python3'
}

function pythonAiApiPlugin() {
  let aiProcess

  return {
    name: 'margintrix-python-ai-api',
    async configureServer(server) {
      const healthUrl = 'http://localhost:8000/api/health'

      try {
        const existingApi = await fetch(healthUrl)
        if (existingApi.ok) return
      } catch {
        // Start the Python API when no server is already running.
      }

      aiProcess = spawn(findPython(), [
        join(frontendRoot, 'src', 'ai_api', 'app.py'),
      ], {
        cwd: frontendRoot,
        stdio: 'inherit',
        env: process.env,
      })

      const startedAt = Date.now()
      while (Date.now() - startedAt < 10000) {
        try {
          const health = await fetch(healthUrl)
          if (health.ok) break
        } catch {
          // Wait for Flask to finish starting.
        }
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 250))
      }

      server.httpServer?.once('close', () => {
        aiProcess?.kill()
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), pythonAiApiPlugin()],
  server: {
    proxy: {
      '/api/ai': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor',
              test: /node_modules[\\/]/,
            },
          ],
        },
      },
    },
  },
})
