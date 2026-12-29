import { CATEGORIES, CATEGORY_ORDER, WASTE_ITEMS } from '../data/wasteItems.js';
import { GARBAGE_CLASS_META } from '../data/garbageClasses.js';

// 浏览器端垃圾个体识别：
// 1) 垃圾检测模型 Waste-YOLO11m（khanhromvn/waste-detection-yolo11，MIT，INT8 量化）定位每个垃圾个体；
// 2) 双视觉编码器集成（256px 端到端微调的 CLIP ViT-B/16 与 SigLIP ViT-B/16），各自接 267 类细分类头，
//    两个头的 logit 等权融合后得到 267 类概率（val_phase2 全量 14,965 张 Top-1 91.13%，旧类 91.39%）；
// 3) 额外用 3×3 网格裁剪补充电池、药瓶、灯管等检测器较难覆盖的小物件；
// 4) 用非垃圾场景提示词拒识风景、人物等画面（CLIP 编码器与文本塔共享特征空间，提供 margin 判据）。
const CLIP_MODEL_ID = 'Xenova/clip-vit-base-patch16';
// 视觉编码器以 256×256 输入训练（位置编码已按 16×16 patch 重采样并固化进 ONNX），预处理器需同步改为 256。
const VISION_INPUT_SIZE = 256;
const BASE_URL = import.meta.env?.BASE_URL || '/';
const YOLO_MODEL_URL = `${BASE_URL}models/waste-yolo11m-int8.onnx`;
const YOLO_MODEL_BYTES = 20.5 * 1024 * 1024;
const CLIP_VISION_MODEL_URL = `${BASE_URL}models/garbage-encoder/onnx/vision_model_quantized.onnx`;
const CLIP_VISION_MODEL_BYTES = 89.4 * 1024 * 1024;
const SIGLIP_VISION_MODEL_URL = `${BASE_URL}models/vision_model_siglip_quantized.onnx`;
const SIGLIP_VISION_MODEL_BYTES = 96.1 * 1024 * 1024;
const HEAD_MODEL_URL = `${BASE_URL}models/garbage-head.bin`;
const HEAD_MODEL_BYTES = 3.2 * 1024 * 1024;
const SIGLIP_HEAD_MODEL_URL = `${BASE_URL}models/garbage-head-siglip.bin`;
const SIGLIP_HEAD_MODEL_BYTES = 4.3 * 1024 * 1024;

// 多物品（堆叠）路径专用模型：多目标检测器随基础模型一起加载（仅 20MB，用于自动路由），
// 堆叠裁剪微调后的双编码器与分类头约 189MB，只在首次进入多物品路径时按需加载。
const PILE_YOLO_MODEL_URL = `${BASE_URL}models/pile/waste-yolo11m-pile-int8.onnx`;
const PILE_YOLO_MODEL_BYTES = 20.9 * 1024 * 1024;
const PILE_CLIP_VISION_MODEL_URL = `${BASE_URL}models/pile/clip_vision_quantized.onnx`;
const PILE_CLIP_VISION_MODEL_BYTES = 89.4 * 1024 * 1024;
const PILE_SIGLIP_VISION_MODEL_URL = `${BASE_URL}models/pile/siglip_vision_quantized.onnx`;
const PILE_SIGLIP_VISION_MODEL_BYTES = 96.1 * 1024 * 1024;
const PILE_HEAD_MODEL_URL = `${BASE_URL}models/pile/clip_head.bin`;
const PILE_HEAD_MODEL_BYTES = 3.2 * 1024 * 1024;
const PILE_SIGLIP_HEAD_MODEL_URL = `${BASE_URL}models/pile/siglip_head.bin`;
const PILE_SIGLIP_HEAD_MODEL_BYTES = 4.3 * 1024 * 1024;
const MIRROR_HOST = 'https://hf-mirror.com/';
const FALLBACK_HOST = 'https://huggingface.co/';
const CLIP_EXPECTED_BYTES = 150 * 1024 * 1024;

// 集成权重：两个 267 类分类头 logit 的加权系数（验证集 14,965 张扫描 0.5/0.5 最优）。
const ENSEMBLE_CLIP_WEIGHT = 0.5;
// 两套编码器的输入标准化参数不同：预处理器先统一输出 [0,1] 像素，再在 JS 中分别标准化。
const CLIP_MEAN = [0.48145466, 0.4578275, 0.40821073];
const CLIP_STD = [0.26862954, 0.26130258, 0.27577711];
const SIGLIP_MEAN = [0.5, 0.5, 0.5];
const SIGLIP_STD = [0.5, 0.5, 0.5];

// 拒识门槛（细分类头缺失时的零样本回退）：整图最高垃圾相似度需比“非垃圾场景”高出一定幅度，且达到最低相似度。
const SCENE_MARGIN = 1.5;
const MIN_GARBAGE_SIM = 25.5;

// 场景拒识门控（针对 267 类 CLIP+SigLIP 集成重新标定）：区域级细分类置信度、整图细分类置信度、
// 文本对齐间隔三者任一满足即视为垃圾画面。离线评估（q8 文本塔口径）：120 张单物品垃圾图 / 2 张垃圾堆示例 /
// 100 个合成多物品场景通过率 99.2% / 100% / 100%，36 张非垃圾场景图（风景、建筑、人物、动物、室内等）拒识 33 张
// （通过集合 n113/n126/s1，与 265 基线一致）。
const GATE_BOX_PROB = 0.25;
const GATE_HEAD_PROB = 0.3;
const GATE_MARGIN_WITH_HEAD = 3.5;
const GATE_MARGIN = 8.0;
const GATE_HEAD_MIN = 0.05;
const GATE_MAX_BOXES = 6;
// 瓦片门控（主体不分明/垃圾堆叠场景）：检测框与整图置信度都低时，局部 3×3 瓦片若出现
// 至少 2 个 top1 ≥0.5 的强瓦片且最高瓦片 ≥0.55，即视为垃圾画面。离线评估：
// 36 张非垃圾场景仍拒识 33 张（通过集合不变），垃圾图通过率 1.000、单物品 0.985、E2 1.000、新类 0.986。
// 仅当基础三路未通过，且文本 margin ≥ 2.0 或整图细分类 headTop ≥ 0.72 时计算瓦片：
// 前者覆盖带黄渍纸团等 margin 足够但框/整图分数偏低的图，后者兜底高置信的新类垃圾图，避免给明显非垃圾场景增加耗时。
// 浏览器实测（q8 文本塔与离线口径存在约 0.3~0.4 的 margin 偏差、瓦片概率约 0.05 偏差）：
// 场景 s4 margin 3.17、黄渍纸团 stained_餐巾纸_05 tileMax 0.588、合成无法归类 headTop 0.745，
// 故 margin_with_head 取 3.5、tile 阈值取 0.55、headTop 下限取 0.72（36 张场景浏览器最高 headTop 0.662）。
const GATE_TILE_PROB = 0.55;
const GATE_TILE_STRONG_PROB = 0.5;
const GATE_TILE_MIN_STRONG = 2;
const GATE_TILE_MARGIN_MIN = 2.0;
const GATE_TILE_HEAD_MIN = 0.72;

// 多物品路径（堆叠裁剪微调的平衡模型）单独标定的门控：微调时排除了「无法归类」类，模糊/无法归类的垃圾图
// 最高置信度整体偏低（如用户样例 4380.jpg 的框与整图最高概率仅 0.216），且微调后 CLIP 特征与旧文本塔的 margin
// 不再可比，因此多物品路径只用检测框/整图细分类置信度，未通过时用瓦片门控兜底。
// 离线统计（E1 堆叠 30 / 真实垃圾 122 / 单物品 150 / 场景 36 / 用户样例 1）：E1、真实垃圾、用户样例 100% 通过，
// 单物品 99.3% 通过；场景 5/36 通过（自动路由下场景不会进入多物品路径，仅手动强制开启时可能误判）。
const PILE_GATE_BOX_PROB = 0.2;
const PILE_GATE_HEAD_PROB = 0.3;

// 证据融合参数（256px 端到端微调模型 + 量化 ONNX 实测缓存扫描得到）：只采用置信度 ≥0.35 的检测框
// （低分框噪声大、且省去多余前向），网格瓦片权重 0.2；整图细分类概率作为强证据（权重 2.0）加入——
// 单物品图整图即目标，与训练分布一致；多物品场景（≥3 个高置信框）整图被稀释，不加入整图证据以免引入误报。
// 267 类离线端到端（单物品 265 张 / 100 个 4 物品场景）：单物品 Top-1 89.81%、Top-3 98.49%、Top-6 99.62%、大类 98.49%；
// 多物品召回@6 91.75%、大类覆盖 99.15%、每图误报 1.49。
const TILE_WEIGHT = 0.2;
const MULTI_BOX_CONF = 0.35;
const TILE_MIN_PROB = 0.2;
const TILE_SECONDARY_RATIO = 0.75;
const TILE_SECONDARY_MIN_PROB = 0.18;
const TILE_SIZE = 0.45;
const TILE_CENTERS = [0.25, 0.5, 0.75];
const FULL_EVIDENCE_WEIGHT = 2.0;
const FULL_EVIDENCE_MULTI_WEIGHT = 0.0;
const FULL_EVIDENCE_MAX_BOXES = 2;

// 垃圾检测模型参数。置信度阈值经 265 张真实图扫描标定：0.35 → 0.15 使漏检图由 51 张降至 10 张，
// 端到端 Top-1 提升 3.02 点；继续降到 0.08 会因低分框引入噪声而回落。
const YOLO_INPUT_SIZE = 640;
const YOLO_CONF = 0.15;
const YOLO_NMS_IOU = 0.35;
const YOLO_MAX_BOXES = 8;
const YOLO_BOX_MARGIN = 0.08;
const YOLO_PAD_VALUE = 114;
const YOLO_NAMES = ['organic', 'recyclable', 'residual'];

// 检测器大类与细分类模型类别的约束关系：organic→厨余，recyclable→可回收，residual→其他/有害。
// 有害垃圾可能被检测器误判为可回收物/厨余（如灯管、电池、药品），因此所有大类都保留有害垃圾候选。
const DETECTOR_ALLOWED_CATEGORIES = {
  organic: ['kitchen', 'hazardous'],
  recyclable: ['recyclable', 'hazardous'],
  residual: ['other', 'hazardous'],
};

// 冲突类别的软降权系数（不再硬排除）：在微调模型上扫描 0.2~1.0，0.2 与 0.35 效果接近且略优，保留检测器先验。
const DETECTOR_CONFLICT_WEIGHT = 0.2;
// 定向降权系数：仅用于「检测器 residual × 细分类 top1 为厨余」冲突（零食包装上的薯片图案、带黄渍纸团被判成蛋）。
// 离线评估（单物品 265 / 多物品 100 / 堆叠合成 30）0.1 与 0.2 指标一致，但能把生成垃圾图中的薯片/蛋压出展示列表。
const DETECTOR_CONFLICT_KITCHEN_WEIGHT = 0.1;

const MIN_EVIDENCE = 0.1;

// 部分物品补充更贴近日常照片的英文同义提示词，提升小目标与易混物品的召回。
const ITEM_ALIAS_PROMPTS = {
  易拉罐: ['soda can', 'aluminum can', 'crushed soda can', 'metal drink can', 'energy drink can'],
  纸箱: ['cardboard box', 'cardboard pizza box'],
  旧报纸: ['newspaper', 'crumpled newspaper'],
  一次性纸杯: ['paper cup', 'disposable paper cup', 'white paper cup'],
  塑料瓶: ['plastic bottle', 'clear plastic water bottle'],
  玻璃瓶: ['glass bottle', 'green glass bottle'],
  果皮: ['fruit peel', 'banana peel'],
  果核: ['fruit core', 'apple core'],
  废电池: ['AA batteries', 'two batteries', 'cylindrical batteries', 'alkaline batteries', 'rechargeable batteries'],
  纽扣电池: ['button cell battery', 'coin battery', 'small round battery'],
  过期药品: ['medicine bottle with pills', 'pill bottle', 'expired medicine', 'medicine bottle'],
  荧光灯管: ['spiral light bulb', 'CFL light bulb', 'compact fluorescent lamp', 'energy saving light bulb'],
  白炽灯泡: ['light bulb', 'incandescent bulb'],
  一次性口罩: ['disposable face mask', 'surgical mask', 'white face mask'],
  陶瓷碗: ['ceramic bowl', 'broken ceramic bowl'],
  塑料袋: ['plastic bag', 'black garbage bag'],
  纸巾: ['crumpled tissue', 'white tissue paper', 'used tissue paper', 'paper napkin', 'tissue paper', 'used tissues'],
  油漆桶: ['paint can', 'paint tin', 'metal paint bucket', 'can of paint'],
  卫生纸: ['toilet paper', 'roll of toilet paper'],
};

// 非垃圾场景提示词：用于拒识风景、人物、动物、干净房间等没有垃圾的画面。
const SCENE_PROMPTS = [
  'a photo of a mountain landscape with a lake',
  'a photo of nature scenery',
  'a photo of a clean empty room',
  'a photo of a person',
  'a photo of an animal',
  'a photo of a building',
  'a photo of a clear sky',
];

export const SENSITIVITY_LEVELS = [
  {
    key: 'strict',
    label: '严格',
    hint: '只保留证据最充分的类型，最多 2 种',
    relativeScore: 0.5,
    maxItems: 2,
  },
  {
    key: 'balanced',
    label: '标准',
    hint: '兼顾准确与覆盖，最多 6 种',
    relativeScore: 0.32,
    maxItems: 6,
  },
  {
    key: 'loose',
    label: '宽松',
    hint: '列出更多可能性，最多 7 种',
    relativeScore: 0.18,
    maxItems: 7,
  },
];

export const SENSITIVITY_MAP = Object.fromEntries(SENSITIVITY_LEVELS.map((level) => [level.key, level]));

// 双路径：单物品路径沿用原检测器 + 原双编码器 + 原分类头（val_single 集成 91.12%）；
// 多物品（堆叠）路径使用多目标检测器 + 堆叠裁剪微调后的双编码器/分类头（E1 合成堆叠 recall@6 34.0% → 46.8%）。
// 自动路由：用多目标检测器做一次轻量检测，高置信框 ≥2 且存在重叠对（IoU>0.1）判定为堆叠场景；
// 标定：E1 合成堆叠 30 张全部命中，multis 2×2 网格 100 张（不重叠）全部留在单物品路径，真实单物品/场景见 route_stats。
// 也可由用户手动开关强制进入多物品路径。
// 堆叠模式下放宽展示上限与相对权重门槛，主卡片列出高/中置信个体，其余候选放入「更多可能」折叠列表。
const PILE_AUTO_MIN_BOXES = 2;
const PILE_AUTO_OVERLAP_IOU = 0.1;
// 多物品场景整图被多个物体稀释，但保留 0.5 权重的整图证据可提升大类覆盖（E1 big@6 73.3% → 80.2%）。
const PILE_FULL_EVIDENCE_MULTI_WEIGHT = 0.5;
const PILE_SENSITIVITY = {
  strict: { maxItems: 6, relativeScore: 0.32 },
  balanced: { maxItems: 10, relativeScore: 0.16 },
  loose: { maxItems: 12, relativeScore: 0.08 },
};
const PILE_LOW_CONFIDENCE_MAX = 8;
const PILE_LOW_CONFIDENCE_RATIO = 0.05;

const recognisableItems = WASTE_ITEMS.filter((item) => item.en);

// 把 267 个训练类别映射为展示用的物品条目：知识库中有同名物品时复用其投放提示和别名。
const KB_BY_NAME = new Map(WASTE_ITEMS.map((item) => [item.name, item]));
const modelItems = GARBAGE_CLASS_META.map((meta) => {
  const kb = KB_BY_NAME.get(meta.name);
  const categoryMeta = CATEGORIES[meta.category] || CATEGORIES.other;
  const sameCategory = Boolean(kb) && kb.category === meta.category;
  return {
    id: `model-${meta.index}`,
    name: meta.name,
    category: meta.category,
    aliases: sameCategory ? kb.aliases || [] : [],
    tip: sameCategory ? kb.tip : `按${categoryMeta.name}投放：${categoryMeta.rules[0]}。`,
    classIndex: meta.index,
  };
});

let transformersModule = null;
let assetsPromise = null;
let loadedAssets = null;

async function loadTransformers() {
  if (!transformersModule) {
    transformersModule = await import('@xenova/transformers');
  }
  return transformersModule;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeRows(tensor, rowCount) {
  const { data, dims } = tensor;
  const dim = dims[dims.length - 1];
  const rows = [];
  for (let row = 0; row < rowCount; row += 1) {
    const offset = row * dim;
    let norm = 0;
    for (let i = 0; i < dim; i += 1) norm += data[offset + i] ** 2;
    const length = Math.sqrt(norm) || 1;
    const vector = new Float32Array(dim);
    for (let i = 0; i < dim; i += 1) vector[i] = data[offset + i] / length;
    rows.push(vector);
  }
  return rows;
}

function softmax(values) {
  const max = Math.max(...values);
  const exps = values.map((value) => Math.exp(value - max));
  const sum = exps.reduce((acc, value) => acc + value, 0) || 1;
  return exps.map((value) => value / sum);
}

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

function similarityList(vectors, target) {
  return vectors.map((vector) => dot(vector, target) * 100);
}

function argmax(values) {
  let best = 0;
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] > values[best]) best = i;
  }
  return best;
}

// 按检测框外扩 margin 裁剪出单个个体区域。
function cropDetection(image, detection, width, height) {
  const box = detection.box;
  const boxWidth = box.x2 - box.x1;
  const boxHeight = box.y2 - box.y1;
  return cropRegion(
    image,
    (box.x1 - boxWidth * YOLO_BOX_MARGIN) * width,
    (box.y1 - boxHeight * YOLO_BOX_MARGIN) * height,
    (box.x2 + boxWidth * YOLO_BOX_MARGIN) * width,
    (box.y2 + boxHeight * YOLO_BOX_MARGIN) * height,
  );
}

function intersectionOverUnion(a, b) {
  const x1 = Math.max(a.x1, b.x1);
  const y1 = Math.max(a.y1, b.y1);
  const x2 = Math.min(a.x2, b.x2);
  const y2 = Math.min(a.y2, b.y2);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const areaA = (a.x2 - a.x1) * (a.y2 - a.y1);
  const areaB = (b.x2 - b.x1) * (b.y2 - b.y1);
  return intersection / (areaA + areaB - intersection + 1e-6);
}

function describeFile(file) {
  if (file.includes('text_model')) return '文本模型（约 60MB）';
  if (file.includes('tokenizer')) return '分词器';
  if (file.includes('preprocessor') || file.includes('processor')) return '图像预处理器';
  return '模型文件';
}

// 检测器类别与 CLIP 物品大类是否一致：organic→厨余，recyclable→可回收，residual→其他/有害。
function isDetectorCompatible(detectorLabel, itemCategory) {
  if (detectorLabel === 'organic') return itemCategory === 'kitchen';
  if (detectorLabel === 'recyclable') return itemCategory === 'recyclable';
  return itemCategory === 'other' || itemCategory === 'hazardous';
}

async function loadYoloSession(url, expectedBytes, label, report, from, to) {
  const ort = await import('onnxruntime-web');
  ort.env.wasm.wasmPaths = '/ort/';
  ort.env.wasm.numThreads = 1;

  const detail = `正在加载${label}…`;
  report(from, detail);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${label}加载失败：HTTP ${response.status}`);
  const total = Number(response.headers.get('content-length')) || expectedBytes;
  let buffer;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      report(from + Math.round(((to - from) * received) / total), detail);
    }
    buffer = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      buffer.set(chunk, offset);
      offset += chunk.length;
    }
  } else {
    buffer = new Uint8Array(await response.arrayBuffer());
  }
  report(to, `正在初始化${label}…`);
  const session = await ort.InferenceSession.create(buffer, { executionProviders: ['wasm'] });
  return { ort, session };
}

// 加载细分类头权重（视觉特征 → 双层 MLP → 267 类 logit），二进制格式见 export_finetuned.py / export_siglip.py。
function parseGarbageHead(buffer) {
  const view = new DataView(buffer);
  const magic = view.getInt32(0, true);
  if (magic !== 0x47524231) throw new Error('细分类头格式不正确');
  const dim = view.getInt32(4, true);
  const hidden = view.getInt32(8, true);
  const classes = view.getInt32(12, true);
  let offset = 16;
  const take = (length) => {
    const array = new Float32Array(buffer, offset, length);
    offset += length * 4;
    return array;
  };
  const mean = take(dim);
  const std = take(dim);
  const W1 = take(dim * hidden);
  const b1 = take(hidden);
  const W2 = take(hidden * classes);
  const b2 = take(classes);
  return { dim, hidden, classes, mean, std, W1, b1, W2, b2 };
}

async function fetchBufferWithProgress(url, expectedBytes, onProgress) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`模型文件加载失败：HTTP ${response.status}`);
  const total = Number(response.headers.get('content-length')) || expectedBytes;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      onProgress?.(Math.min(1, received / total));
    }
    const buffer = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      buffer.set(chunk, offset);
      offset += chunk.length;
    }
    return buffer.buffer;
  }
  return response.arrayBuffer();
}

async function loadGarbageHead(url, expectedBytes, label, report, from, to) {
  report(from, `正在加载${label}…`);
  const buffer = await fetchBufferWithProgress(url, expectedBytes, (ratio) => {
    report(from + Math.round((to - from) * ratio), `正在加载${label}…`);
  });
  report(to, `正在初始化${label}…`);
  return parseGarbageHead(buffer);
}

// 在 JS 中执行 dim→hidden→267 的双层 MLP，输入为 L2 归一化后的视觉特征，返回 267 类 logit。
function applyGarbageHeadLogits(head, vector) {
  const { dim, hidden, classes, mean, std, W1, b1, W2, b2 } = head;
  const norm = new Float32Array(dim);
  for (let i = 0; i < dim; i += 1) norm[i] = (vector[i] - mean[i]) / std[i];
  const z1 = new Float32Array(hidden);
  for (let h = 0; h < hidden; h += 1) {
    let sum = b1[h];
    for (let i = 0; i < dim; i += 1) sum += norm[i] * W1[i * hidden + h];
    z1[h] = sum > 0 ? sum : 0;
  }
  const logits = new Float32Array(classes);
  for (let c = 0; c < classes; c += 1) {
    let sum = b2[c];
    for (let h = 0; h < hidden; h += 1) sum += z1[h] * W2[h * classes + c];
    logits[c] = sum;
  }
  return logits;
}

async function loadAssets(host, onProgress) {
  const {
    AutoTokenizer,
    AutoProcessor,
    CLIPTextModelWithProjection,
    env,
  } = await loadTransformers();

  // 分词器、预处理器与文本模型走镜像站远程加载；本地只部署微调后的视觉编码器与细分类头。
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  env.remoteHost = host;
  env.remotePathTemplate = '{model}/resolve/{revision}/';
  env.backends.onnx.wasm.wasmPaths = '/ort/';
  env.backends.onnx.wasm.numThreads = 1;

  const files = new Map();
  let stage = '加载分词器与图像预处理器';
  let lastPercent = 0;
  const report = (percent, detail) => {
    lastPercent = Math.max(lastPercent, percent);
    onProgress?.(lastPercent, detail);
  };
  const progressCallback = (event) => {
    if (!event || event.status !== 'progress' || !event.file) return;
    const previous = files.get(event.file) || 0;
    files.set(event.file, Math.max(previous, event.loaded || 0));
    let loaded = 0;
    for (const value of files.values()) loaded += value;
    const estimated = Math.min(70, Math.round((loaded / CLIP_EXPECTED_BYTES) * 70));
    if (estimated > lastPercent) report(estimated, `${stage}：${describeFile(event.file)}`);
  };

  report(2, `${stage}…`);
  const tokenizer = await AutoTokenizer.from_pretrained(CLIP_MODEL_ID, { progress_callback: progressCallback });
  const processor = await AutoProcessor.from_pretrained(CLIP_MODEL_ID, { progress_callback: progressCallback });
  // 远端预处理器默认按 224px 缩放/裁剪，微调视觉编码器按 256px 训练，这里覆盖为 256（短边缩放到 256 后中心裁剪）；
  // 同时把标准化置为恒等变换，输出 [0,1] 原始像素，两套编码器各自的均值/方差在 JS 中分别处理。
  const imageProcessor = processor.feature_extractor;
  if (imageProcessor) {
    imageProcessor.size = { shortest_edge: VISION_INPUT_SIZE };
    imageProcessor.crop_size = VISION_INPUT_SIZE;
    imageProcessor.image_mean = [0, 0, 0];
    imageProcessor.image_std = [1, 1, 1];
  }

  stage = '加载文本模型';
  report(5, `${stage}（仅首次约 60MB）…`);
  const textModel = await CLIPTextModelWithProjection.from_pretrained(CLIP_MODEL_ID, {
    quantized: true,
    progress_callback: progressCallback,
  });

  // 双视觉编码器（CLIP / SigLIP）随站点静态托管，各由一个 Web Worker 持有 onnxruntime-web 会话并行推理。
  stage = '加载视觉模型';
  report(25, `${stage}（约 185MB）…`);
  const visionClip = await loadVisionClient(
    CLIP_VISION_MODEL_URL, CLIP_VISION_MODEL_BYTES, 'CLIP 视觉模型（约 85MB）', report, 25, 49,
  );
  const visionSiglip = await loadVisionClient(
    SIGLIP_VISION_MODEL_URL, SIGLIP_VISION_MODEL_BYTES, 'SigLIP 视觉模型（约 92MB）', report, 49, 70,
  );

  // 垃圾检测模型加载失败时仍可用网格裁剪完成识别。
  let yolo = null;
  try {
    yolo = await loadYoloSession(YOLO_MODEL_URL, YOLO_MODEL_BYTES, '垃圾检测模型（约 20MB）', report, 70, 77);
  } catch (error) {
    console.warn('[classifier] 垃圾检测模型加载失败，改用多区域裁剪模式', error);
  }

  // 多目标检测模型（约 20MB）：只用于双路径路由与多物品路径；加载失败时自动退回单物品路径。
  let pileYolo = null;
  try {
    pileYolo = await loadYoloSession(
      PILE_YOLO_MODEL_URL, PILE_YOLO_MODEL_BYTES, '多目标检测模型（约 20MB）', report, 77, 84,
    );
  } catch (error) {
    console.warn('[classifier] 多目标检测模型加载失败，将只使用单物品路径', error);
  }

  // 细分类头：两个编码器各接一个 267 类分类头，logit 等权融合。
  // 加载失败时回退到 CLIP 零样本分类，保证识别功能可用。
  let head = null;
  let headSiglip = null;
  try {
    head = await loadGarbageHead(HEAD_MODEL_URL, HEAD_MODEL_BYTES, '细分类模型（约 3MB）', report, 84, 89);
    headSiglip = await loadGarbageHead(
      SIGLIP_HEAD_MODEL_URL, SIGLIP_HEAD_MODEL_BYTES, 'SigLIP 细分类模型（约 4MB）', report, 89, 94,
    );
  } catch (error) {
    console.warn('[classifier] 细分类模型加载失败，回退到 CLIP 零样本分类', error);
    head = null;
    headSiglip = null;
  }

  // 将每种垃圾的名称（及同义提示词）编码成向量并取平均，作为该类型的文本原型（仅用于整图场景判断）。
  report(96, '正在编码垃圾类型标签…');
  const prompts = [];
  const promptOwners = [];
  recognisableItems.forEach((item, index) => {
    prompts.push(`a photo of a ${item.en}`);
    promptOwners.push(index);
    for (const alias of ITEM_ALIAS_PROMPTS[item.name] || []) {
      prompts.push(`a photo of a ${alias}`);
      promptOwners.push(index);
    }
  });
  const sceneOffset = prompts.length;
  prompts.push(...SCENE_PROMPTS);

  const textInputs = tokenizer(prompts, { padding: true, truncation: true });
  const { text_embeds } = await textModel(textInputs);
  const allVectors = normalizeRows(text_embeds, prompts.length);

  const itemVectors = recognisableItems.map(() => null);
  for (let p = 0; p < sceneOffset; p += 1) {
    const owner = promptOwners[p];
    const vector = allVectors[p];
    if (!itemVectors[owner]) itemVectors[owner] = new Float32Array(vector.length);
    for (let i = 0; i < vector.length; i += 1) itemVectors[owner][i] += vector[i];
  }
  itemVectors.forEach((vector) => {
    let norm = 0;
    for (let i = 0; i < vector.length; i += 1) norm += vector[i] ** 2;
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < vector.length; i += 1) vector[i] /= norm;
  });
  const sceneVectors = allVectors.slice(sceneOffset);

  report(100, '识别模型已就绪');
  return { processor, visionClip, visionSiglip, itemVectors, sceneVectors, yolo, pileYolo, head, headSiglip };
}

async function getClassifier(onProgress) {
  if (loadedAssets) {
    onProgress?.(100, '识别模型已就绪');
    return loadedAssets;
  }
  if (!assetsPromise) {
    assetsPromise = (async () => {
      try {
        loadedAssets = await loadAssets(MIRROR_HOST, onProgress);
      } catch (error) {
        console.warn('[classifier] 镜像站加载失败，尝试 Hugging Face 官方源', error);
        loadedAssets = await loadAssets(FALLBACK_HOST, onProgress);
      }
      return loadedAssets;
    })().catch((error) => {
      assetsPromise = null;
      loadedAssets = null;
      throw error;
    });
  }
  return assetsPromise;
}

// 多物品路径模型（堆叠裁剪微调的 CLIP / SigLIP 编码器与分类头，约 189MB）：
// 首次进入多物品路径时按需加载并缓存，单物品路径不会触发这部分下载与内存占用。
async function loadPileAssets(onProgress) {
  const report = (percent, detail) => onProgress?.(Math.max(0, Math.min(100, percent)), detail);
  report(2, '正在加载多目标识别模型（约 189MB，仅首次）…');
  const visionClip = await loadVisionClient(
    PILE_CLIP_VISION_MODEL_URL, PILE_CLIP_VISION_MODEL_BYTES, '多目标 CLIP 视觉模型（约 85MB）', report, 2, 40,
  );
  const visionSiglip = await loadVisionClient(
    PILE_SIGLIP_VISION_MODEL_URL, PILE_SIGLIP_VISION_MODEL_BYTES, '多目标 SigLIP 视觉模型（约 92MB）', report, 40, 80,
  );
  const head = await loadGarbageHead(
    PILE_HEAD_MODEL_URL, PILE_HEAD_MODEL_BYTES, '多目标 CLIP 细分类模型（约 3MB）', report, 80, 89,
  );
  const headSiglip = await loadGarbageHead(
    PILE_SIGLIP_HEAD_MODEL_URL, PILE_SIGLIP_HEAD_MODEL_BYTES, '多目标 SigLIP 细分类模型（约 4MB）', report, 89, 98,
  );
  report(100, '多目标识别模型已就绪');
  return { visionClip, visionSiglip, head, headSiglip };
}

let pileAssetsPromise = null;
let loadedPileAssets = null;

async function getPileClassifier(onProgress) {
  if (loadedPileAssets) {
    onProgress?.(100, '多目标识别模型已就绪');
    return loadedPileAssets;
  }
  if (!pileAssetsPromise) {
    pileAssetsPromise = loadPileAssets(onProgress)
      .then((assets) => {
        loadedPileAssets = assets;
        return assets;
      })
      .catch((error) => {
        pileAssetsPromise = null;
        throw error;
      });
  }
  return pileAssetsPromise;
}

// 视觉编码器 Worker 客户端：负责初始化会话并把裁剪图张量送进 Worker 推理，返回 L2 归一化特征向量。
function createVisionClient(buffer, wasmPaths) {
  const worker = new Worker(new URL('./visionWorker.js', import.meta.url), { type: 'module' });
  let nextId = 1;
  const pending = new Map();
  worker.onmessage = (event) => {
    const { id, ok, vector, error } = event.data;
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (ok) entry.resolve(vector);
    else entry.reject(new Error(error || '视觉模型推理失败'));
  };
  worker.onerror = (event) => {
    const error = new Error(event?.message || '视觉模型 Worker 出错');
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  };
  const call = (message, transfer = []) => new Promise((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...message, id }, transfer);
  });
  return {
    init: () => call({ type: 'init', buffer, wasmPaths, threads: 1 }, [buffer]),
    run: (raw, mean, std) => call({ type: 'run', raw, mean, std, size: VISION_INPUT_SIZE }, [raw.buffer]),
  };
}

async function loadVisionClient(url, expectedBytes, label, report, from, to) {
  report(from, `正在加载${label}…`);
  const buffer = await fetchBufferWithProgress(url, expectedBytes, (ratio) => {
    report(from + Math.round((to - from) * ratio), `正在加载${label}…`);
  });
  report(to, `正在初始化${label}…`);
  const wasmPaths = new URL(`${BASE_URL}ort/`, window.location.href).href;
  const client = createVisionClient(buffer, wasmPaths);
  await client.init();
  return client;
}

// 提取双编码器特征：clip 为 512 维（同时用于文本对齐/场景拒识），siglip 为 768 维；
// 两个 Worker 并行推理，耗时约等于单个编码器。
async function embedImage(assets, image) {
  const { pixel_values } = await assets.processor(image);
  const raw = pixel_values.data;
  const clipInput = new Float32Array(raw);
  const siglipInput = new Float32Array(raw);
  const [clip, siglip] = await Promise.all([
    assets.visionClip.run(clipInput, CLIP_MEAN, CLIP_STD),
    assets.visionSiglip.run(siglipInput, SIGLIP_MEAN, SIGLIP_STD),
  ]);
  return { clip, siglip };
}

// 双头 logit 等权融合后 softmax，得到 267 类概率。
function ensembleHeadProbs(assets, feat) {
  const zc = applyGarbageHeadLogits(assets.head, feat.clip);
  const zs = applyGarbageHeadLogits(assets.headSiglip, feat.siglip);
  const mixed = new Array(zc.length);
  for (let i = 0; i < zc.length; i += 1) {
    mixed[i] = ENSEMBLE_CLIP_WEIGHT * zc[i] + (1 - ENSEMBLE_CLIP_WEIGHT) * zs[i];
  }
  return softmax(mixed);
}

function cropRegion(image, x1, y1, x2, y2) {
  const left = clamp(Math.round(x1), 0, image.width - 1);
  const top = clamp(Math.round(y1), 0, image.height - 1);
  const right = clamp(Math.round(x2), 0, image.width - 1);
  const bottom = clamp(Math.round(y2), 0, image.height - 1);
  if (right <= left || bottom <= top) return null;
  return image.crop([left, top, right, bottom]);
}

// 用双编码器提取裁剪图特征，经各自细分类头后融合 logit，得到 267 类概率。
async function classifyCrop(assets, crop) {
  if (!assets.head || !assets.headSiglip) return null;
  const feat = await embedImage(assets, crop);
  return ensembleHeadProbs(assets, feat);
}

// 按检测器大类对 267 类概率做软降权并归一化：与检测一致的类别保留原权重，冲突类别乘以 0.2。
function maskClassifierProbs(probs, detectorLabel) {
  const allowed = DETECTOR_ALLOWED_CATEGORIES[detectorLabel];
  if (!allowed) return probs;
  const masked = new Float32Array(probs.length);
  let sum = 0;
  for (let i = 0; i < probs.length; i += 1) {
    const weight = allowed.includes(modelItems[i].category) ? 1 : DETECTOR_CONFLICT_WEIGHT;
    masked[i] = probs[i] * weight;
    sum += masked[i];
  }
  if (sum <= 1e-9) return probs;
  for (let i = 0; i < masked.length; i += 1) masked[i] /= sum;
  return masked;
}

function topProbIndices(probs, count = 2) {
  const best = [];
  for (let i = 0; i < probs.length; i += 1) {
    const prob = probs[i];
    if (prob <= 0) continue;
    if (best.length < count) {
      best.push({ index: i, prob });
      best.sort((a, b) => b.prob - a.prob);
    } else if (prob > best[best.length - 1].prob) {
      best[best.length - 1] = { index: i, prob };
      best.sort((a, b) => b.prob - a.prob);
    }
  }
  return best;
}

// 将图片按 YOLO 要求做 letterbox 缩放（640×640，灰边填充）并归一化到 NCHW。
function buildYoloInput(image) {
  const size = YOLO_INPUT_SIZE;
  const width = image.width;
  const height = image.height;
  const data = image.data;
  const channels = Math.max(1, Math.round(data.length / (width * height)));
  const scale = Math.min(size / width, size / height);
  const resizedWidth = Math.max(1, Math.round(width * scale));
  const resizedHeight = Math.max(1, Math.round(height * scale));
  const padX = Math.floor((size - resizedWidth) / 2);
  const padY = Math.floor((size - resizedHeight) / 2);
  const plane = size * size;
  const input = new Float32Array(3 * plane).fill(YOLO_PAD_VALUE / 255);

  for (let dy = 0; dy < resizedHeight; dy += 1) {
    const sourceY = clamp((dy + 0.5) / scale - 0.5, 0, height - 1);
    const y0 = Math.floor(sourceY);
    const y1 = Math.min(height - 1, y0 + 1);
    const fy = sourceY - y0;
    const destRow = (padY + dy) * size + padX;
    const row0 = y0 * width;
    const row1 = y1 * width;
    for (let dx = 0; dx < resizedWidth; dx += 1) {
      const sourceX = clamp((dx + 0.5) / scale - 0.5, 0, width - 1);
      const x0 = Math.floor(sourceX);
      const x1 = Math.min(width - 1, x0 + 1);
      const fx = sourceX - x0;
      const i00 = (row0 + x0) * channels;
      const i01 = (row0 + x1) * channels;
      const i10 = (row1 + x0) * channels;
      const i11 = (row1 + x1) * channels;
      const dest = destRow + dx;
      for (let c = 0; c < 3; c += 1) {
        const channel = Math.min(c, channels - 1);
        const top = data[i00 + channel] * (1 - fx) + data[i01 + channel] * fx;
        const bottom = data[i10 + channel] * (1 - fx) + data[i11 + channel] * fx;
        input[c * plane + dest] = (top * (1 - fy) + bottom * fy) / 255;
      }
    }
  }
  return { data: input, dims: [1, 3, size, size], scale, padX, padY };
}

function decodeYoloOutput(tensor, imageWidth, imageHeight, inputInfo) {
  const { dims, data } = tensor;
  const channels = dims[1];
  const anchors = dims[2];
  const classCount = channels - 4;
  const { scale, padX, padY } = inputInfo;
  const candidates = [];

  for (let i = 0; i < anchors; i += 1) {
    let score = 0;
    let classIndex = 0;
    for (let c = 0; c < classCount; c += 1) {
      const value = data[(4 + c) * anchors + i];
      if (value > score) {
        score = value;
        classIndex = c;
      }
    }
    if (score < YOLO_CONF) continue;
    const cx = data[i];
    const cy = data[anchors + i];
    const w = data[2 * anchors + i];
    const h = data[3 * anchors + i];
    const x1 = clamp((cx - w / 2 - padX) / scale / imageWidth, 0, 1);
    const y1 = clamp((cy - h / 2 - padY) / scale / imageHeight, 0, 1);
    const x2 = clamp((cx + w / 2 - padX) / scale / imageWidth, 0, 1);
    const y2 = clamp((cy + h / 2 - padY) / scale / imageHeight, 0, 1);
    candidates.push({
      label: YOLO_NAMES[classIndex] || String(classIndex),
      score,
      box: { x1, y1, x2, y2 },
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const candidate of candidates) {
    if (kept.some((item) => intersectionOverUnion(item.box, candidate.box) > YOLO_NMS_IOU)) continue;
    kept.push(candidate);
    if (kept.length >= YOLO_MAX_BOXES) break;
  }
  return kept;
}

// 运行指定检测器（输入 640 letterbox，输出 NMS 后的个体框）。
async function detectObjects(yolo, image) {
  if (!yolo?.session) return [];
  try {
    const { ort, session } = yolo;
    const inputInfo = buildYoloInput(image);
    const inputTensor = new ort.Tensor('float32', inputInfo.data, inputInfo.dims);
    const output = await session.run({ [session.inputNames[0]]: inputTensor });
    return decodeYoloOutput(output[session.outputNames[0]], image.width, image.height, inputInfo);
  } catch (error) {
    console.warn('[classifier] 垃圾检测推理失败，已跳过检测框', error);
    return [];
  }
}

// 统计检测框之间的重叠对数（IoU > 阈值）：堆叠场景的框互相遮挡重叠，网格摆放的多物品场景几乎不重叠。
function countOverlapPairs(detections, iouThreshold) {
  let pairs = 0;
  for (let i = 0; i < detections.length; i += 1) {
    for (let j = i + 1; j < detections.length; j += 1) {
      if (intersectionOverUnion(detections[i].box, detections[j].box) > iouThreshold) pairs += 1;
    }
  }
  return pairs;
}

/**
 * 对一张垃圾照片做个体识别，分两条路径：
 * - 单物品路径（默认）：原检测器 + 原双编码器/分类头，保持单物品识别精度不变；
 * - 多物品（堆叠）路径：多目标检测器 + 堆叠裁剪微调后的双编码器/分类头，自动在检测框 ≥2 且互相重叠时启用，
 *   也可由 pileMode 手动强制开启。
 * 返回按证据分数排序的候选种类，以及每个个体的定位框 proposals。
 */
export async function analyzeImage(blob, { onProgress, pileMode = false } = {}) {
  const started = performance.now();
  const baseAssets = await getClassifier(onProgress);
  const { RawImage } = await loadTransformers();

  const image = await RawImage.fromBlob(blob);
  const width = image.width;
  const height = image.height;

  // 0. 双路径路由：先用多目标检测器做一次轻量检测（约 20MB，随基础模型常驻），
  //    高置信框 ≥2 且存在重叠对时判定为堆叠场景，切换到多物品路径。
  const routeDetections = await detectObjects(baseAssets.pileYolo, image);
  const routeHigh = routeDetections.filter((detection) => detection.score >= MULTI_BOX_CONF);
  const overlapPairs = countOverlapPairs(routeHigh, PILE_AUTO_OVERLAP_IOU);
  const autoPile = Boolean(baseAssets.pileYolo) && routeHigh.length >= PILE_AUTO_MIN_BOXES && overlapPairs >= 1;

  let usePile = false;
  let pileAssets = null;
  if (baseAssets.pileYolo && (Boolean(pileMode) || autoPile)) {
    try {
      pileAssets = await getPileClassifier(onProgress);
      usePile = true;
    } catch (error) {
      console.warn('[classifier] 多目标识别模型加载失败，回退单物品路径', error);
    }
  }

  // 多物品路径复用基础模型的分词器/预处理器与文本原型，替换检测器、双编码器与分类头。
  const assets = usePile ? { ...baseAssets, ...pileAssets, yolo: baseAssets.pileYolo } : baseAssets;
  const detections = usePile ? routeDetections : await detectObjects(baseAssets.yolo, image);
  const confidentDetections = detections.filter((detection) => detection.score >= MULTI_BOX_CONF);
  const isPile = usePile;

  // 1. 整图特征与拒识：先判断画面里是否像有垃圾。
  const fullFeat = await embedImage(assets, image);
  const fullVector = fullFeat.clip;
  const fullSims = similarityList(assets.itemVectors, fullVector);
  const fullProbs = softmax(fullSims);
  const topIndex = argmax(fullProbs);
  const sceneSims = similarityList(assets.sceneVectors, fullVector);
  const sceneTopIndex = argmax(sceneSims);
  const margin = fullSims[topIndex] - sceneSims[sceneTopIndex];
  const useTrainedClassifier = Boolean(assets.head && assets.headSiglip);

  // 1.1 检测器框已在路由阶段得到，这里只保留高置信框用于后续证据与拒识（区域级细分类置信度辅助判断画面是否含垃圾）。

  // 1.2 高置信框先做细分类（最多 GATE_MAX_BOXES 个）：一方面给出区域级置信度用于拒识，
  // 另一方面结果缓存下来，通过拒识后直接复用，不重复前向。
  const gateProbs = new Map();
  let boxProbMax = 0;
  if (useTrainedClassifier) {
    for (const detection of confidentDetections.slice(0, GATE_MAX_BOXES)) {
      const crop = await cropDetection(image, detection, width, height);
      if (!crop) continue;
      const probs = await classifyCrop(assets, crop);
      if (!probs) continue;
      gateProbs.set(detection, probs);
      for (let i = 0; i < probs.length; i += 1) {
        if (probs[i] > boxProbMax) boxProbMax = probs[i];
      }
    }
  }
  const fullHeadProbs = useTrainedClassifier ? ensembleHeadProbs(assets, fullFeat) : null;
  const headTop = fullHeadProbs ? Math.max(...fullHeadProbs) : 0;
  const baseGatePass = useTrainedClassifier
    ? isPile
      ? boxProbMax >= PILE_GATE_BOX_PROB || headTop >= PILE_GATE_HEAD_PROB
      : boxProbMax >= GATE_BOX_PROB
        || (headTop >= GATE_HEAD_PROB && margin >= GATE_MARGIN_WITH_HEAD)
        || (margin >= GATE_MARGIN && headTop >= GATE_HEAD_MIN)
    : margin >= SCENE_MARGIN && fullSims[topIndex] >= MIN_GARBAGE_SIM;

  // 1.3 3×3 瓦片概率：细分类模式下按需计算并缓存（门控通过后在 2.2 复用，不重复前向）。
  let tileCache = null;
  const computeTiles = async () => {
    if (tileCache) return tileCache;
    tileCache = [];
    for (const cy of TILE_CENTERS) {
      for (const cx of TILE_CENTERS) {
        const x1 = Math.max(0, cx - TILE_SIZE / 2);
        const y1 = Math.max(0, cy - TILE_SIZE / 2);
        const crop = await cropRegion(
          image,
          x1 * width,
          y1 * height,
          Math.min(1, x1 + TILE_SIZE) * width - 1,
          Math.min(1, y1 + TILE_SIZE) * height - 1,
        );
        if (!crop) continue;
        const probs = await classifyCrop(assets, crop);
        if (!probs) continue;
        tileCache.push({
          box: {
            x1,
            y1,
            x2: Math.min(1, x1 + TILE_SIZE),
            y2: Math.min(1, y1 + TILE_SIZE),
          },
          probs,
        });
      }
    }
    return tileCache;
  };

  // 1.4 瓦片门控：基础三路未通过且 margin 或整图置信度达到前置条件时，用局部瓦片置信度兜底判断画面是否含垃圾。
  // 多物品路径不依赖 margin，未通过基础门控时直接计算瓦片兜底。
  let tileGatePass = false;
  if (useTrainedClassifier && !baseGatePass && (isPile || margin >= GATE_TILE_MARGIN_MIN || headTop >= GATE_TILE_HEAD_MIN)) {
    const tiles = await computeTiles();
    let tileMax = 0;
    let strongTiles = 0;
    for (const { probs } of tiles) {
      let top = 0;
      for (let i = 0; i < probs.length; i += 1) {
        if (probs[i] > top) top = probs[i];
      }
      if (top > tileMax) tileMax = top;
      if (top >= GATE_TILE_STRONG_PROB) strongTiles += 1;
    }
    tileGatePass = tileMax >= GATE_TILE_PROB && strongTiles >= GATE_TILE_MIN_STRONG;
  }
  const isGarbageScene = baseGatePass || tileGatePass;

  const top = {
    item: recognisableItems[topIndex],
    similarity: fullSims[topIndex],
    prob: fullProbs[topIndex],
  };
  const sceneTop = {
    prompt: SCENE_PROMPTS[sceneTopIndex],
    similarity: sceneSims[sceneTopIndex],
  };

  if (!isGarbageScene) {
    return {
      confident: false,
      reason: 'not-garbage',
      candidates: [],
      proposals: [],
      top,
      sceneTop,
      pile: { active: false, auto: false, manual: Boolean(pileMode), path: 'single', overlapPairs },
      regionInfo: { tilesUsed: 0, detectionBoxes: detections.length, detectorAvailable: Boolean(assets.yolo?.session) },
      elapsedMs: Math.round(performance.now() - started),
    };
  }

  // 2. 证据累加：垃圾检测框 + 3×3 网格裁剪。优先用 267 类细分类模型，缺失时回退到 CLIP 零样本。
  const evidence = new Float32Array(useTrainedClassifier ? modelItems.length : recognisableItems.length);
  const proposals = [];
  const addRegionEvidence = (vector, accept) => {
    const sims = similarityList(assets.itemVectors, vector);
    const probs = softmax(sims);
    const order = probs
      .map((prob, index) => ({ index, prob }))
      .sort((a, b) => b.prob - a.prob);
    accept(order, (index, value) => {
      evidence[index] += value;
    });
  };

  // 2.0 整图证据：单物品图整图即目标（与微调训练分布一致），整图细分类概率作为强证据加入；
  // 多物品场景（高置信框数量 > FULL_EVIDENCE_MAX_BOXES）整图特征被多个物体稀释：
  // 单物品路径不加入整图证据，多物品路径保留 0.5 权重以提升大类覆盖（离线 E1 big@6 73.3% → 80.2%）。
  let fullEvidenceWeight = 0;
  if (fullHeadProbs) {
    const multiFullWeight = isPile ? PILE_FULL_EVIDENCE_MULTI_WEIGHT : FULL_EVIDENCE_MULTI_WEIGHT;
    const fullWeight = confidentDetections.length > FULL_EVIDENCE_MAX_BOXES
      ? multiFullWeight
      : FULL_EVIDENCE_WEIGHT;
    if (fullWeight > 0) {
      fullEvidenceWeight = fullWeight;
      for (let i = 0; i < fullHeadProbs.length; i += 1) evidence[i] += fullWeight * fullHeadProbs[i];
    }
  }

  // 2.1 垃圾检测模型：定位每个个体，再用细分类模型对裁剪图判断具体种类。
  // 检测器的材质大类作为先验约束候选类别（如 recyclable 只从可回收物类别中取值）。
  // 只采用置信度 ≥ MULTI_BOX_CONF 的检测框：低分框多为误检或只覆盖物体局部，实测会拉低准确率并增加耗时。
  const detectionBoxes = detections.length;
  const tileWeight = TILE_WEIGHT;
  if (confidentDetections.length) {
    const activeDetections = confidentDetections;
    const boxResults = [];
    for (const detection of activeDetections) {
      const box = detection.box;
      const crop = await cropDetection(image, detection, width, height);
      if (!crop) continue;
      if (useTrainedClassifier) {
        const probs = gateProbs.get(detection) || (await classifyCrop(assets, crop));
        if (!probs) continue;
        const masked = maskClassifierProbs(probs, detection.label);
        const [first] = topProbIndices(masked, 1);
        if (!first) continue;
        const item = modelItems[first.index];
        // 定向降权：检测器判 residual（其他垃圾）但细分类 top1 属于厨余时（如包装上的薯片图案被判成薯片、
        // 带黄渍纸团被判成蛋），不做归一化、直接按冲突权重计入证据；其余冲突沿用原归一化逻辑。
        const conflictKitchen = detection.label === 'residual' && item.category === 'kitchen';
        const boxProb = conflictKitchen ? probs[first.index] * DETECTOR_CONFLICT_KITCHEN_WEIGHT : first.prob;
        boxResults.push({ detection, box, first, item, boxProb });
      } else {
        const { clip: vector } = await embedImage(assets, crop);
        const sims = similarityList(assets.itemVectors, vector);
        const probs = softmax(sims);
        const order = probs
          .map((prob, index) => ({ index, prob }))
          .sort((a, b) => b.prob - a.prob);
        const [first] = order;
        if (!first) continue;
        boxResults.push({ detection, box, first, item: recognisableItems[first.index], boxProb: first.prob });
      }
    }
    for (const result of boxResults) {
      const { detection, box, first, item, boxProb } = result;
      const quality = useTrainedClassifier
        ? 1
        : isDetectorCompatible(detection.label, item.category) || first.prob >= 0.35
          ? 1
          : 0.3;
      const contribution = detection.score * boxProb * quality;
      evidence[first.index] += contribution;
      proposals.push({
        item,
        prob: first.prob,
        score: contribution,
        source: 'detector',
        box,
        detectorLabel: detection.label,
        detectorScore: detection.score,
      });
    }
  }

  // 2.2 3×3 网格裁剪：补充电池、药瓶、灯管等检测器较难覆盖的小物件。
  let tilesUsed = 0;
  if (useTrainedClassifier) {
    // 细分类模式复用 1.3 的瓦片概率缓存（门控已计算时不再重复前向）。
    const tiles = await computeTiles();
    for (const { box: tileBox, probs } of tiles) {
      const [first, second] = topProbIndices(probs, 2);
      if (!first || first.prob < TILE_MIN_PROB) continue;
      tilesUsed += 1;
      evidence[first.index] += tileWeight * first.prob;
      proposals.push({
        item: modelItems[first.index],
        prob: first.prob,
        score: tileWeight * first.prob,
        source: 'region',
        box: tileBox,
      });
      if (
        second &&
        second.prob >= TILE_SECONDARY_MIN_PROB &&
        second.prob >= TILE_SECONDARY_RATIO * first.prob
      ) {
        evidence[second.index] += tileWeight * second.prob;
        proposals.push({
          item: modelItems[second.index],
          prob: second.prob,
          score: tileWeight * second.prob,
          source: 'region',
          box: tileBox,
        });
      }
    }
  } else {
    for (const cy of TILE_CENTERS) {
      for (const cx of TILE_CENTERS) {
        const x1 = Math.max(0, cx - TILE_SIZE / 2);
        const y1 = Math.max(0, cy - TILE_SIZE / 2);
        const crop = await cropRegion(
          image,
          x1 * width,
          y1 * height,
          Math.min(1, x1 + TILE_SIZE) * width - 1,
          Math.min(1, y1 + TILE_SIZE) * height - 1,
        );
        if (!crop) continue;
        const tileBox = {
          x1,
          y1,
          x2: Math.min(1, x1 + TILE_SIZE),
          y2: Math.min(1, y1 + TILE_SIZE),
        };
        const { clip: vector } = await embedImage(assets, crop);
        addRegionEvidence(vector, (order, add) => {
          const [first, second] = order;
          if (!first || first.prob < TILE_MIN_PROB) return;
          tilesUsed += 1;
          add(first.index, tileWeight * first.prob);
          proposals.push({
            item: recognisableItems[first.index],
            prob: first.prob,
            score: tileWeight * first.prob,
            source: 'region',
            box: tileBox,
          });
          if (
            second &&
            second.prob >= TILE_SECONDARY_MIN_PROB &&
            second.prob >= TILE_SECONDARY_RATIO * first.prob
          ) {
            add(second.index, tileWeight * second.prob);
            proposals.push({
              item: recognisableItems[second.index],
              prob: second.prob,
              score: tileWeight * second.prob,
              source: 'region',
              box: tileBox,
            });
          }
        });
      }
    }
  }

  const candidates = Array.from(evidence)
    .map((score, index) => ({ item: (useTrainedClassifier ? modelItems : recognisableItems)[index], score }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const confident = candidates.length > 0 && candidates[0].score >= MIN_EVIDENCE;

  console.debug(
    '[garbage-recognizer]',
    `path: ${isPile ? 'pile' : 'single'} regions: box(${detectionBoxes})+tiles(${tilesUsed}) overlapPairs(${overlapPairs})`,
    candidates
      .slice(0, 8)
      .map((entry) => `${entry.item.name}:${entry.score.toFixed(2)}`)
      .join(' | '),
  );

  return {
    confident,
    reason: confident ? '' : 'low-signal',
    candidates,
    proposals,
    // 整图 267 类概率与已计入的整图权重：供展示层按物体聚合大类时把整图证据归入单物品个体。
    fullProbs: fullHeadProbs,
    fullWeight: fullEvidenceWeight,
    pile: { active: isPile, auto: autoPile, manual: Boolean(pileMode), path: isPile ? 'pile' : 'single', overlapPairs },
    top,
    sceneTop,
    regionInfo: { tilesUsed, detectionBoxes, detectorAvailable: Boolean(assets.yolo?.session) },
    elapsedMs: Math.round(performance.now() - started),
  };
}

// 与检测框重叠的瓦片并入该检测框个体（不单独出卡片）；其余瓦片按空间重叠且同一大类合并为区域个体。
const TILE_BOX_ASSIGN_MARGIN = 0.06;
const REGION_IOU_ASSIGN = 0.3;
const REGION_IOU_MERGE = 0.25;

function boxCenterInside(inner, outer) {
  const cx = (inner.x1 + inner.x2) / 2;
  const cy = (inner.y1 + inner.y2) / 2;
  return cx >= outer.x1 && cx <= outer.x2 && cy >= outer.y1 && cy <= outer.y2;
}

function unionBox(a, b) {
  return {
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
    x2: Math.max(a.x2, b.x2),
    y2: Math.max(a.y2, b.y2),
  };
}

function categoryTip(category) {
  const meta = CATEGORIES[category] || CATEGORIES.other;
  return `按${meta.name}投放：${meta.rules[0]}。`;
}

function createObject(box, source) {
  return {
    box,
    coverBox: box,
    source,
    catScores: {},
    fineScores: new Map(),
    totalScore: 0,
  };
}

function addFineEvidence(object, item, score) {
  if (!(score > 0)) return;
  object.catScores[item.category] = (object.catScores[item.category] || 0) + score;
  object.totalScore += score;
  const existing = object.fineScores.get(item.id);
  if (existing) existing.score += score;
  else object.fineScores.set(item.id, { item, score });
}

function winningCategory(object) {
  let best = null;
  let bestScore = 0;
  for (const [category, score] of Object.entries(object.catScores)) {
    if (score > bestScore) {
      best = category;
      bestScore = score;
    }
  }
  return best;
}

function winningScore(object) {
  return Object.values(object.catScores).reduce((max, score) => (score > max ? score : max), 0);
}

/**
 * 按灵敏度筛选最终展示的垃圾个体并归一化权重；输出按四大类聚合，每个个体一张卡片，
 * 主类别为四大类之一，细类只作为参考（fineNames）。
 * 返回项：{ index, item, category, categoryName, fineNames, tip, score, share, source, box }；
 * box 为 0~1 归一化坐标；source：detector（目标检测定位的个体）、region（局部区域推断）或 full（整图）。
 */
export function selectDetected(result, sensitivityKey = 'balanced') {
  if (!result?.confident) return [];
  const baseConfig = SENSITIVITY_MAP[sensitivityKey] || SENSITIVITY_MAP.balanced;
  const config = result?.pile?.active
    ? { ...baseConfig, ...(PILE_SENSITIVITY[baseConfig.key] || {}) }
    : baseConfig;
  const proposals = result.proposals || [];

  // 1) 检测框个体：每个高置信检测框一个个体。
  const objects = [];
  for (const proposal of proposals) {
    if (proposal.source !== 'detector' || !proposal.box) continue;
    const object = createObject(proposal.box, 'detector');
    addFineEvidence(object, proposal.item, proposal.score);
    objects.push(object);
  }

  // 2) 3×3 瓦片提案：先按瓦片框分组（同一瓦片的 top1/top2 细类属于同一区域）。
  const tileGroups = new Map();
  for (const proposal of proposals) {
    if (proposal.source !== 'region' || !proposal.box) continue;
    const { x1, y1, x2, y2 } = proposal.box;
    const key = `${x1.toFixed(4)},${y1.toFixed(4)},${x2.toFixed(4)},${y2.toFixed(4)}`;
    let group = tileGroups.get(key);
    if (!group) {
      group = createObject(proposal.box, 'region');
      tileGroups.set(key, group);
    }
    addFineEvidence(group, proposal.item, proposal.score);
  }

  // 2.1 与检测框重叠（瓦片中心落在检测框外扩范围内或 IoU 达标）的瓦片并入该检测框个体，
  //     避免同一物体被检测框和多个瓦片重复拆成多张卡片。
  const freeGroups = [];
  for (const group of tileGroups.values()) {
    let owner = null;
    let ownerIoU = 0;
    for (const object of objects) {
      if (object.source !== 'detector' || !object.box) continue;
      const mx = (object.box.x2 - object.box.x1) * TILE_BOX_ASSIGN_MARGIN;
      const my = (object.box.y2 - object.box.y1) * TILE_BOX_ASSIGN_MARGIN;
      const expanded = {
        x1: object.box.x1 - mx,
        y1: object.box.y1 - my,
        x2: object.box.x2 + mx,
        y2: object.box.y2 + my,
      };
      const iou = intersectionOverUnion(group.box, object.box);
      if (!boxCenterInside(group.box, expanded) && iou < REGION_IOU_ASSIGN) continue;
      if (!owner || iou > ownerIoU) {
        owner = object;
        ownerIoU = iou;
      }
    }
    if (owner) {
      for (const entry of group.fineScores.values()) addFineEvidence(owner, entry.item, entry.score);
    } else {
      freeGroups.push(group);
    }
  }

  // 2.2 未归属检测框的瓦片：空间重叠且属于同一大类的合并为一个区域个体。
  const regionObjects = [];
  for (const group of freeGroups) {
    const category = winningCategory(group);
    let merged = null;
    for (const object of regionObjects) {
      if (winningCategory(object) !== category) continue;
      if (intersectionOverUnion(object.coverBox, group.coverBox) >= REGION_IOU_MERGE) {
        merged = object;
        break;
      }
    }
    if (merged) {
      if (group.totalScore > merged.totalScore) merged.box = group.box;
      merged.coverBox = unionBox(merged.coverBox, group.coverBox);
      for (const entry of group.fineScores.values()) addFineEvidence(merged, entry.item, entry.score);
    } else {
      regionObjects.push(group);
    }
  }
  objects.push(...regionObjects);

  // 3) 整图证据（单物品场景，权重 fullWeight）：归入得分最高的个体；没有个体时单独成卡片。
  const { fullProbs } = result;
  const fullWeight = result.fullWeight || 0;
  if (fullProbs && fullWeight > 0) {
    const fullObject = createObject(null, 'full');
    for (let i = 0; i < fullProbs.length; i += 1) {
      if (fullProbs[i] > 0) addFineEvidence(fullObject, modelItems[i], fullWeight * fullProbs[i]);
    }
    if (objects.length) {
      let target = objects[0];
      let targetScore = winningScore(target);
      for (const object of objects.slice(1)) {
        const score = winningScore(object);
        if (score > targetScore) {
          target = object;
          targetScore = score;
        }
      }
      for (const entry of fullObject.fineScores.values()) addFineEvidence(target, entry.item, entry.score);
    } else {
      objects.push(fullObject);
    }
  }

  // 4) 每个个体取证据最高的大类为主类别，该大类下的细类按证据排序作为参考。
  const entries = [];
  for (const object of objects) {
    const category = winningCategory(object);
    if (!category) continue;
    const score = object.catScores[category];
    const fineList = Array.from(object.fineScores.values())
      .filter((entry) => entry.item.category === category)
      .sort((a, b) => b.score - a.score);
    if (!(score > 0) || !fineList.length) continue;
    entries.push({ object, category, score, fineList });
  }
  entries.sort((a, b) => b.score - a.score);
  const topScore = entries[0]?.score || 0;
  if (!topScore) return [];
  const picked = entries
    .filter((entry) => entry.score / topScore >= config.relativeScore)
    .slice(0, config.maxItems);
  const total = picked.reduce((sum, entry) => sum + entry.score, 0) || 1;
  return picked.map((entry, pickIndex) => {
    const { object, category, score, fineList } = entry;
    return {
      index: pickIndex + 1,
      item: fineList[0].item,
      category,
      categoryName: CATEGORIES[category]?.name || category,
      fineNames: fineList.slice(0, 2).map((fine) => fine.item.name),
      tip: categoryTip(category),
      score,
      share: score / total,
      source: object.source,
      box: object.box || null,
    };
  });
}

/** 把识别到的垃圾个体按四大类聚合，占比按各大类证据权重加权并归一化。 */
export function buildCategoryBreakdown(detected) {
  const total = detected.reduce((sum, entry) => sum + entry.score, 0) || 1;
  return CATEGORY_ORDER.map((key) => {
    const group = detected.filter((entry) => entry.category === key);
    if (!group.length) return null;
    const weight = group.reduce((sum, entry) => sum + entry.score, 0);
    return {
      key,
      share: weight / total,
      count: group.length,
      items: group.flatMap((entry) => entry.fineNames),
    };
  })
    .filter(Boolean)
    .sort((a, b) => b.share - a.share);
}

/**
 * 堆叠模式的「更多可能（低置信）」列表：从全部候选类别中排除主卡片已展示的细类，
 * 按相对最高证据的比例截取剩余候选（最多 PILE_LOW_CONFIDENCE_MAX 项），供前端折叠展示。
 */
export function selectLowConfidence(result, detected = [], sensitivityKey = 'balanced') {
  if (!result?.pile?.active) return [];
  const candidates = result.candidates || [];
  if (!candidates.length) return [];
  const shown = new Set();
  for (const entry of detected) {
    if (entry.item?.id) shown.add(entry.item.id);
    if (entry.item?.name) shown.add(entry.item.name);
    for (const name of entry.fineNames || []) shown.add(name);
  }
  // 分母取「最高候选证据」与「最高主卡片证据」的较大值：主卡片按检测框大类约束聚合，
  // 可能出现候选榜首类别未进入主卡片的情况，用主卡片证据做分母避免低置信列表出现 100% 的相对占比。
  const topScore = Math.max(candidates[0]?.score || 0, detected[0]?.score || 0) || 1;
  const out = [];
  for (const candidate of candidates) {
    if (!(candidate.score > 0)) break;
    const ratio = candidate.score / topScore;
    if (ratio < PILE_LOW_CONFIDENCE_RATIO) break;
    const { item } = candidate;
    if (!item || shown.has(item.id) || shown.has(item.name)) continue;
    shown.add(item.id);
    shown.add(item.name);
    out.push({
      item,
      category: item.category,
      categoryName: CATEGORIES[item.category]?.name || item.category,
      fineName: item.name,
      ratio,
    });
    if (out.length >= PILE_LOW_CONFIDENCE_MAX) break;
  }
  return out;
}
