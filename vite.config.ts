import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

const REMOTE_MEDIA_ORIGIN = process.env.VITE_MEDIA_ORIGIN || 'https://nce.xiao27.com'

function remoteMediaFallbackPlugin(): Plugin {
  return {
    name: 'remote-media-fallback',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url
        if (!rawUrl || (!rawUrl.startsWith('/audio/') && !rawUrl.startsWith('/images/'))) {
          return next()
        }
        const pathname = rawUrl.split('?')[0] ?? rawUrl
        let decoded: string
        try {
          decoded = decodeURIComponent(pathname)
        } catch {
          return next()
        }
        const localFile = path.join(process.cwd(), 'public', decoded)
        if (fs.existsSync(localFile)) {
          return next()
        }
        res.statusCode = 302
        res.setHeader('Location', `${REMOTE_MEDIA_ORIGIN}${rawUrl}`)
        res.end()
      })
    },
    closeBundle() {
      // 音频与图片已托管在 Cloudflare R2，不打包进 dist/ Static Assets
      for (const dir of ['audio', 'images']) {
        fs.rmSync(path.join(process.cwd(), 'dist', dir), { recursive: true, force: true })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  plugins: [
    vue({
      template: {
        // /audio/* 与 /images/* 托管在 Cloudflare R2，不作为本地模块静态打包
        transformAssetUrls: false,
      },
    }),
    remoteMediaFallbackPlugin(),
  ],
})
