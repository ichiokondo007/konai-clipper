import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

const alias = { '@shared': resolve(import.meta.dirname, 'src/shared') }

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'node', environment: 'node', include: ['tests/**/*.test.ts'], exclude: ['tests/renderer/**'] } },
      { resolve: { alias }, test: { name: 'renderer', environment: 'jsdom', include: ['tests/renderer/**/*.test.{ts,tsx}'] } }
    ]
  }
})
