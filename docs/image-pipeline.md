# 生图管线与课程插画验收规范

## 1. 生图通道与并发控制

### 1.1 首选通道：Antigravity 内置 `image-generator` 子代理（Nano Banana）

日常修补与分批重画（每批 ≤30 帧）直接调用内置 `image-generator` 子代理：
- **并发上限 2–3 个**：同时发 5–6 个并发会触发服务器端 `HTTP 503` 拥堵；控制在 2–3 并发成功率接近 100%。
- **输出位置**：`image-generator` 固定输出 `.jpg` 到当前会话的 artifact 根目录；审图通过后用 `scripts/pack_images.py` 统一转 WebP 并切缩略图。
- **额度基准**：Ultra / 5x 账号单 5 小时窗口可稳跑 30+ 帧（实时余量在 Antigravity App **Settings > Usage** 查看）。

### 1.2 备选通道：Antigravity CLI（`agy`）

仅在需要无人值守大批量脚本挂机时使用（cwd 设为课程图片目录，参考 `scripts/nce1/generate_l137_storyboard.py`）：

```bash
agy --add-dir . --dangerously-skip-permissions --print-timeout 8m -p "<prompt>"
```

注意检查 `~/.gemini/antigravity-cli/scratch/` 拷回与字节数防假文件。

### 1.3 核心原理：像素锚点编辑，而非重复文生图

一致性的关键是让模型**看到锚点图的像素**。除每课第一张锚点图外，一律传锚点图做图像编辑：

```text
Edit the reference image to create a 16:9 wide landscape Studio Ghibli hand-drawn ink and watercolor illustration.
Base reference image: <anchor_path>
Keep the EXACT same <场景要素清单>, <人物名 + 发型 + 服装>, and watercolor style.
Make ONLY these changes: 1) ... 2) ...
Wide 16:9 landscape framing. Strictly NO text, NO letters, NO signs anywhere.
```

- **锚点选择**：默认用同课合格帧（或新画的 `scene1_b`）作锚点；连续剧情用上一帧链式编辑；人物性别/年龄画错时可传双参考图（原帧作构图底座 + 换好人的帧作身份参考）。
- **最小改动优先**：先判哪些课只需调 JSON 映射（0 帧）、哪些课只需补 1–3 帧对齐现有锚点，仅对整课串课或整课错景的课做 5 帧重画。

### 1.4 硬约束（防踩坑）

1. **防 Cloudflare CDN 缓存**：禁止用旧文件名原地覆盖已上线图片。替换已上线图必须换新文件名（加 `_b` / `_c` 后缀），同步更新课程 JSON 与 `curriculum.json` 缩略图。
2. **宽幅横版**：必须为 16:9 宽幅（`1344×756` / `1376×768` / `1408×768`），严禁 1:1 方图；`pack_images.py` 会自动拦截非横版图与同课重复假文件。
3. **格式与缩略图**：正图 WebP（`quality=82, method=6`），更换开场图时同步生成 480px 宽缩略图 `thumb_b.webp`（`quality=80, method=6`）并更新 `src/data/curriculum.json`。

## 2. 批量质检与修复标准流程

1. **自动扫描 + 5×5 总览拼图**：
   ```bash
   python3 scripts/audit_images.py nce2 41 55 --out-dir /tmp/visual-nce-audit
   ```
   自动查出 HTTP 错误、方图、重复哈希假文件、图数不足 5 张，并按每 5 课输出一张 5×5 总览拼图。**先看总览拼图再精查疑似问题帧**，避免逐张读取 50+ 原图撑爆上下文。
2. **通读问题课台词**：对照 `src/data/lessons/<id>.json` 的 `segments`，按严重度分级（P0 串课/错人错景/方图/文字污染/角色复制；P1 假文件/映射错位/局部变装）。
3. **生成与单帧审图**：2–3 并发调用 `image-generator`，每帧用 `Read` 验收通过再入库。
4. **打包与写 JSON**：用 `scripts/pack_images.py` 批量转 WebP + 缩略图，更新 `src/data/lessons/*.json` 与 `src/data/curriculum.json`，`jq empty` 校验语法。
5. **同步、部署与线上复核**：
   ```bash
   npm run sync:media && npm run deploy
   python3 scripts/audit_images.py nce2 41 55 --live --out-dir /tmp/visual-nce-verify
   ```
   再由内置 `browser` 子代理抽查/全量核验线上页面，确认零残余缺陷后提交 `main`。

## 3. 视觉风格与验收标准

- **画风**：带水彩质感的吉卜力工作室（Studio Ghibli）手绘插画风，严禁写实、3D 渲染或科幻厚涂。
- **人物与场景一致性**：全课发型、服装、年龄、空间布局连贯；同性别多角色同帧加 `STRICTLY N INDIVIDUALS ONLY` 防角色复制。
- **叙事对齐**：画面与对应 `segment` 剧情进度一致，不提前剧透，无凭空多出的角色。
- **环境纯净度**：画面严禁任何文字、数字、外文海报、字幕或带字气泡（招牌、证书、车牌一律画空白）。
- **性别校验**：不确定角色性别时先查 `src/data/voice-profiles/{book}.json`（男 <155Hz，女 175–260Hz，儿童 >260Hz），模糊区结合文本称谓交叉确认。

## 4. 图片继承机制（LessonView）

- 无 `image` 字段的 segment 继承最近一个有图 segment 的图片；根 `image` 仅在首个有图 segment 之前作为默认背景。
- 封面缩略图（`curriculum.json`）应与开场图（根 `image`）保持一致。
