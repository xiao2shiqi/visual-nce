# Visual NCE 项目规则

新概念英语可视化学习站（Vite + Vue 3 + Tailwind + Cloudflare Workers + R2）。

## 1. 生图与课程媒体（按需读取）

- 生成、修改、补画或验收课程插画，或核对 `.lrc` 台词与角色声纹时，先读 [docs/image-pipeline.md](./docs/image-pipeline.md)。

## 2. 设计规范（强制）

修改任何界面前先读根目录 [BRAND.md](./BRAND.md)。核心硬约束：

- **主题**：支持浅色 / 深色 / 跟随系统三种，选择存 `localStorage` 的 `xiao27-theme` 键。
- **配色**：黑白灰占九成；彩色仅用于有含义的小面积点缀（琥珀=进行中，绿=完成，红=错误），不用于大面积填充或主按钮。
- **使用语义类**：组件里一律使用 `bg-base`、`bg-raised`、`text-ink`、`border-line`、`.btn-primary` 等语义类（不要写死 `bg-zinc-900`、`text-white`、`#09090b` 等固定色值，否则主题切换失效）。例外见 [BRAND.md](./BRAND.md)。
- **圆角三档**：`rounded-md` / `rounded-xl` / `rounded-full`。

## 3. Git 与发布规则

- 始终在 `main` 分支直接工作，及时提交。
- 媒体资源（`public/audio/` 与 `public/images/`）托管在 Cloudflare R2（`visual-nce-media`），不进 Git 也不打包进 `dist/`；新增或替换媒体后运行 `npm run sync:media` 增量同步到 R2。
- 本地开发（`npm run dev`）缺少本地媒体时自动 302 回退到 `https://nce.xiao27.com`。
- 发布命令：`npm run deploy`（等价于 `npm run build && wrangler deploy`），部署目标：`nce.xiao27.com`（`wrangler.jsonc`）。
