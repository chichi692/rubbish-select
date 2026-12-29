# rubbish-select — 浏览器端本地垃圾识别系统

基于 **Vue 3 + Vite + ONNX Runtime Web** 的垃圾图片识别与投放指导应用。所有模型推理都在浏览器本地完成，**图片不会上传到任何服务器**。

## 功能特性

- **图片识别**：上传图片或使用内置示例图，自动识别画面中的垃圾并给出投放建议。
- **单物品 / 多物品双路径**：默认走单物品路径保持单物品精度；多目标检测器发现 ≥2 个高置信框且互相重叠时自动切换到多物品（堆叠）路径，也可用「多目标识别（垃圾堆模式）」开关手动强制。结果区徽标显示当前路径（单物品识别 / 多物品识别 · 自动 / 手动）。
- **267 个细分类别**：在 265 个中文垃圾类别基础上新增「其他垃圾-零食包装」「其他垃圾-无法归类」，并映射到可回收物 / 有害垃圾 / 厨余垃圾 / 其他垃圾四大类。
- **多证据融合**：YOLO11m-int8 目标检测 + 3×3 瓦片 + 整图分类证据加权融合，支持单物品、多物品与堆叠场景；多物品路径额外展示「更多可能（低置信）」折叠列表。
- **场景拒识门控**：非垃圾场景（风景、人物等）直接拒识，不强行给出结果。
- **大类为主、细类参考**：结果卡片以四大类为主标题、细分类为参考，同一物体的检测框与瓦片自动归组，避免重复计数。
- **分类知识库**：内置 119 种常见物品、15 组易混对照与热门物品，支持关键词搜索与投放规则查询。

## 技术栈

| 层 | 技术 |
|---|---|
| 前端框架 | Vue 3.5 + Vite 6 |
| 浏览器推理 | @xenova/transformers 2.17.2 + onnxruntime-web 1.14（WASM，Web Worker 并行） |
| 视觉编码器 | 单物品路径：CLIP ViT-B/16-256 + SigLIP ViT-B/16-256（微调 + int8）；多物品路径：堆叠裁剪平衡微调的 CLIP/SigLIP 双编码器（int8），各自双头 logit 集成 |
| 目标检测 | 单物品路径：YOLO11m-int8（`public/models/waste-yolo11m-int8.onnx`）；多物品路径：合成堆叠数据微调的 YOLO11m 多目标检测器 QDQ int8（`public/models/pile/waste-yolo11m-pile-int8.onnx`） |
| 场景门控 | 单物品路径：CLIP 文本塔零样本 margin + 细分类头置信度 + 瓦片强证据多路判定；多物品路径：独立标定的检测框/整图置信度 + 瓦片兜底 |

## 识别效果（离线评估）

| 评估集 | 指标 |
|---|---|
| 全量验证集 val_phase2（14,965 张，267 类） | top1 **91.13%**，top3 **97.47%**，大类 **97.96%** |
| 单物品验证集 val_single（14,857 张，剔除无法归类） | top1 **91.12%**（调权 91.19%），大类 **97.99%**（单物品路径保持不变） |
| 端到端单物品（267 类，含检测/瓦片/门控） | top1 **89.81%**，大类 **98.49%** |
| 端到端多物品（2×2 网格，走单物品路径） | 召回@6 **91.75%**，每图误报 1.49 |
| 端到端堆叠 E1（30 张 5–8 件共 188 件，走多物品路径） | 召回@6 **34.04% → 46.81%**，召回@10 **38.30% → 48.40%**，大类覆盖@10 **83.72% → 86.05%**，每图误报@6 3.70 → 3.07 |
| 自动路由标定（多目标检测器：高置信框≥2 且存在重叠对 IoU>0.1） | E1 堆叠 **100%** 进多物品路径；2×2 网格 0/100、真实单物品 2/150、非垃圾场景 0/36 误入 |

### 阶段 3 实验：SigLIP2-base-384 单物品专项（离线最优，尚未接入前端）

- 仅使用单物品数据训练（`train_single.csv` 134,300 张），关闭多物体拼图增强，并补充 15 个弱类共 716 张采集筛选图片。
- `google/siglip2-base-patch16-384` 全量微调（93.2M 参数，384×384 输入，2+2 轮）：单模型 val_single top1 **91.64%**（较原单模型 +2.6pt）。
- 4 路集成（SigLIP2-base-384 权重 0.548 + 原 CLIP/SigLIP 集成）：top1 **92.58%**、top3 **98.11%**、大类 **98.53%**、macro **92.88%**。
- ONNX 导出发现 SigLIP2-base-384 全 MatMul int8 量化掉点严重（cos 0.84，准确率 91.3%→82.7%），定位敏感层为 MLP fc2，采用混合量化（fc2 保留 fp32、其余 MatMul int8）后 cos 0.993、准确率无掉点，产物见 `../garbage_train/deploy_siglip2_base_384_plus/`（未纳入本仓库）。

## 快速开始

环境：Node.js 18+（本机无 npm 时可直接使用 node 运行 vite）。

```bash
# 安装依赖
npm install

# 开发模式（默认 http://localhost:5173）
npm run dev
# 或：node node_modules/vite/bin/vite.js --host localhost --port 5173

# 生产构建
npm run build
npm run preview
```

Windows 下也可直接双击 `启动网站.bat`，会自动检测并启动 5173 端口服务后打开浏览器。

> 首次打开页面需要联网从 HuggingFace（或 hf-mirror）加载 CLIP 文本塔（约 60MB，仅用于场景拒识门控）；单物品路径基础模型约 280MB 随仓库本地提供，多物品路径的编码器与分类头（约 190MB）在首次识别垃圾堆时按需加载并缓存。推理速度：单图混合示例约 20–45 秒，多物品路径约 13–20 秒，纯场景图约 3–6 秒（单线程 WASM、双 Worker 并行）。

## 目录结构

```
rubbish_select/
├─ public/
│  ├─ models/                     # 本地推理模型（ONNX / 分类头权重）
│  │  ├─ garbage-encoder/         # CLIP ViT-B/16-256 视觉编码器（config + onnx）
│  │  ├─ vision_model_siglip_quantized.onnx
│  │  ├─ garbage-head.bin         # CLIP 512→1024→267 分类头
│  │  ├─ garbage-head-siglip.bin  # SigLIP 768→1024→267 分类头
│  │  ├─ waste-yolo11m-int8.onnx  # 单物品路径目标检测器
│  │  └─ pile/                    # 多物品（堆叠）路径模型
│  │     ├─ waste-yolo11m-pile-int8.onnx      # 堆叠多目标检测器（QDQ int8）
│  │     ├─ clip_vision_quantized.onnx        # 平衡裁剪微调 CLIP 视觉编码器
│  │     ├─ siglip_vision_quantized.onnx      # 平衡裁剪微调 SigLIP 视觉编码器
│  │     ├─ clip_head.bin                     # CLIP 512→1024→267 分类头
│  │     └─ siglip_head.bin                   # SigLIP 768→1024→267 分类头
│  ├─ ort/                        # onnxruntime-web WASM 运行时
│  └─ samples/                    # 示例图片
├─ src/
│  ├─ lib/imageClassifier.js      # 加载模型、证据融合、门控与结果归组
│  ├─ lib/visionWorker.js         # 视觉编码器 Web Worker
│  ├─ data/garbageClasses.js      # 267 类名称与四大类映射
│  ├─ data/wasteItems.js          # 物品投放知识库（119 物品/15 易混/10 热门）
│  └─ components/                 # 识别、检索与分类指南组件
├─ index.html
├─ vite.config.js
└─ package.json
```

## 模型文件说明

`public/models/` 中已包含推理所需全部本地模型（约 410MB）：单物品路径的 CLIP/SigLIP 视觉编码器 int8 ONNX、两个 267 类分类头权重与 YOLO11m-int8 检测器（约 204MB），以及 `pile/` 下多物品路径的多目标检测器、堆叠裁剪平衡微调的 CLIP/SigLIP 编码器与分类头（约 204MB）。模型由训练与导出脚本产生（基础数据来自 `fritz1024/garbage-classify-with-chinese` 265 类，另含自采与合成堆叠补充数据）。

## 已知限制

- 细分类存在标签噪声与类间歧义（如铝制用品、地铁票、盒子等），细分类 top1 约 91%，四大类准确率约 98%。
- 多物品路径的平衡微调模型排除了「无法归类」训练样本，对模糊/无法归类的垃圾图置信度偏低，因此多物品路径使用独立标定的门控阈值；手动强制多目标模式时少量非垃圾场景可能被误判（自动路由下场景不会进入多物品路径）。
- 浏览器端单线程 WASM 推理较慢，多物品图片可能需要数十秒。
- 场景门控依赖远程加载的 CLIP 文本塔，首次加载需要网络。
