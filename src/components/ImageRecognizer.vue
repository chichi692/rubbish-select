<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { CATEGORIES } from '../data/wasteItems.js';
import {
  SENSITIVITY_LEVELS,
  analyzeImage,
  buildCategoryBreakdown,
  selectDetected,
  selectLowConfidence,
} from '../lib/imageClassifier.js';
import AppIcon from './AppIcon.vue';

const emit = defineEmits(['open-item']);

const SAMPLE_IMAGES = [
  {
    id: 'mixed',
    name: '混合生活垃圾',
    hint: '塑料瓶、纸箱、果皮…',
    url: `${import.meta.env.BASE_URL}samples/pile-mixed.jpg`,
  },
  {
    id: 'hazard',
    name: '有害与其他垃圾',
    hint: '电池、药瓶、灯泡…',
    url: `${import.meta.env.BASE_URL}samples/pile-hazard.jpg`,
  },
];

const fileInput = ref(null);
const cameraInput = ref(null);

const previewUrl = ref('');
const currentName = ref('');
const currentBlob = ref(null);
const dragging = ref(false);
const status = ref('idle'); // idle | working | done | error
const progress = ref({ percent: 0, detail: '' });
const analysis = ref(null);
const errorMessage = ref('');
const notice = ref('');
const sensitivity = ref('balanced');
const pileMode = ref(false);
const hoveredInstance = ref(null);

let noticeTimer = null;

const detected = computed(() =>
  analysis.value ? selectDetected(analysis.value, sensitivity.value) : [],
);
const isConfident = computed(() => Boolean(analysis.value?.confident) && detected.value.length > 0);
const isNotGarbageScene = computed(() => analysis.value?.reason === 'not-garbage');
const categoryBreakdown = computed(() => buildCategoryBreakdown(detected.value));
const pileActive = computed(() => Boolean(analysis.value?.pile?.active));
const pileBadgeText = computed(() => {
  if (!analysis.value?.pile) return '';
  if (!pileActive.value) return '单物品识别';
  return analysis.value.pile.manual ? '多物品识别 · 手动' : '多物品识别 · 自动';
});
const lowConfidence = computed(() => {
  if (!analysis.value || !pileActive.value) return [];
  return selectLowConfidence(analysis.value, detected.value, sensitivity.value);
});
const topDetectedShare = computed(() => detected.value[0]?.share || 1);
const sensitivityHint = computed(
  () => SENSITIVITY_LEVELS.find((level) => level.key === sensitivity.value)?.hint || '',
);
const categoryNames = computed(() =>
  categoryBreakdown.value.map((entry) => CATEGORIES[entry.key].name).join('、'),
);
const isModelLoading = computed(() => status.value === 'working' && progress.value.percent < 100);

function showNotice(message) {
  notice.value = message;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => {
    notice.value = '';
  }, 4000);
}

function formatPercent(share) {
  const percent = share * 100;
  if (percent > 0 && percent < 1) return '<1%';
  return `${Math.round(percent)}%`;
}

function barWidth(share) {
  return `${Math.max(8, Math.round((share / topDetectedShare.value) * 100))}%`;
}

function boxStyle(box) {
  if (!box) return { display: 'none' };
  return {
    left: `${box.x1 * 100}%`,
    top: `${box.y1 * 100}%`,
    width: `${(box.x2 - box.x1) * 100}%`,
    height: `${(box.y2 - box.y1) * 100}%`,
  };
}

function releasePreview() {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value);
    previewUrl.value = '';
  }
}

function handleProgress(percent, detail) {
  progress.value = {
    percent,
    detail: percent >= 100 ? '正在提取图像特征并判断垃圾类别…' : detail,
  };
}

async function runAnalysis(blob) {
  status.value = 'working';
  progress.value = { percent: 0, detail: '正在准备识别模型…' };
  errorMessage.value = '';
  analysis.value = null;
  try {
    const result = await analyzeImage(blob, { onProgress: handleProgress, pileMode: pileMode.value });
    analysis.value = result;
    status.value = 'done';
  } catch (error) {
    console.error('[recognizer] 识别失败', error);
    errorMessage.value =
      '模型加载或识别失败。首次使用需要联网下载约 280MB 的单物品识别模型；多目标识别模型（约 190MB）会在首次识别垃圾堆时按需加载。请检查网络后重试；如果浏览器不支持 WebAssembly，请更换 Chrome / Edge / Safari 新版本。';
    status.value = 'error';
  }
}

function startWithFile(file) {
  if (!file.type.startsWith('image/')) {
    showNotice('请选择图片文件（JPG / PNG / WebP）。');
    return;
  }
  if (file.size > 25 * 1024 * 1024) {
    showNotice('图片过大（超过 25MB），请压缩后再试。');
    return;
  }
  releasePreview();
  previewUrl.value = URL.createObjectURL(file);
  currentName.value = file.name || '我的照片';
  currentBlob.value = file;
  runAnalysis(file);
}

function handleFileInput(event) {
  const [file] = Array.from(event.target.files || []);
  if (file) startWithFile(file);
  event.target.value = '';
}

async function loadSample(sample) {
  notice.value = '';
  try {
    const response = await fetch(sample.url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    releasePreview();
    previewUrl.value = URL.createObjectURL(blob);
    currentName.value = `示例：${sample.name}`;
    currentBlob.value = blob;
    runAnalysis(blob);
  } catch (error) {
    console.warn('[recognizer] 示例图片加载失败', error);
    showNotice('示例图片加载失败，请直接上传本地照片。');
  }
}

function retry() {
  if (currentBlob.value) runAnalysis(currentBlob.value);
}

function togglePileMode() {
  if (status.value === 'working') return;
  pileMode.value = !pileMode.value;
  if (currentBlob.value) runAnalysis(currentBlob.value);
}

function clearImage() {
  releasePreview();
  currentBlob.value = null;
  currentName.value = '';
  analysis.value = null;
  status.value = 'idle';
  errorMessage.value = '';
  progress.value = { percent: 0, detail: '' };
}

function onDragOver(event) {
  event.preventDefault();
  dragging.value = true;
}

function onDragLeave() {
  dragging.value = false;
}

function onDrop(event) {
  event.preventDefault();
  dragging.value = false;
  const [file] = Array.from(event.dataTransfer?.files || []);
  if (file) startWithFile(file);
}

function onPaste(event) {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
  const files = Array.from(event.clipboardData?.files || []);
  const image = files.find((file) => file.type.startsWith('image/'));
  if (image) startWithFile(image);
}

function openDetail(entry) {
  emit('open-item', {
    item: entry.item,
    matchLabel: `模型判断细类 · 画面相对权重 ${formatPercent(entry.share)}`,
  });
}

onMounted(() => {
  window.addEventListener('paste', onPaste);
});

onBeforeUnmount(() => {
  window.removeEventListener('paste', onPaste);
  window.clearTimeout(noticeTimer);
  releasePreview();
});
</script>

<template>
  <section id="recognize" class="section recognizer">
    <div class="container">
      <div class="section-head">
        <div>
          <span class="eyebrow"><AppIcon name="scan" :size="14" /> GARBAGE RECOGNITION</span>
          <h2 class="section-title">拍一堆垃圾，框出每一个垃圾个体</h2>
          <p class="section-desc">
            上传或拍摄一张垃圾堆照片，AI 会找出画面里的每一个垃圾个体：框出它的位置、判断它属于哪一大类垃圾，并给出细类参考和投放提示。
          </p>
        </div>
        <div class="privacy-pill">
          <AppIcon name="shield" :size="15" />
          图片仅在浏览器本地处理，不会上传服务器
        </div>
      </div>

      <div class="workbench">
        <!-- 左侧：上传与预览 -->
        <div class="upload-pane">
          <div
            v-if="!previewUrl"
            class="dropzone"
            :class="{ 'dropzone--active': dragging }"
            role="button"
            tabindex="0"
            @click="fileInput?.click()"
            @keydown.enter.prevent="fileInput?.click()"
            @dragover="onDragOver"
            @dragleave="onDragLeave"
            @drop="onDrop"
          >
            <div class="dropzone__icon">
              <AppIcon name="upload" :size="30" />
            </div>
            <h3>拖拽垃圾堆照片到这里</h3>
            <p>或点击选择照片，也支持粘贴截图（Ctrl / ⌘ + V）</p>
            <div class="dropzone__actions">
              <button class="btn btn--primary" type="button" @click.stop="fileInput?.click()">
                <AppIcon name="image" :size="16" />
                选择照片
              </button>
              <button class="btn btn--ghost" type="button" @click.stop="cameraInput?.click()">
                <AppIcon name="camera" :size="16" />
                拍照
              </button>
            </div>
            <p class="dropzone__hint">支持 JPG / PNG / WebP，单张不超过 25MB</p>
          </div>

          <div v-else class="preview">
            <div class="preview__frame">
              <img :src="previewUrl" alt="待识别的垃圾照片" />
              <div v-if="status === 'working'" class="preview__scan" aria-hidden="true"></div>
              <div v-if="status === 'done' && isConfident" class="bbox-layer">
                <button
                  v-for="entry in detected"
                  :key="entry.index"
                  type="button"
                  class="bbox"
                  :class="[
                    `tone-${entry.category}`,
                    {
                      'bbox--region': entry.source === 'region',
                      'bbox--tag-bottom': entry.box && entry.box.y1 < 0.12,
                      'is-hover': hoveredInstance === entry.index,
                    },
                  ]"
                  :style="boxStyle(entry.box)"
                  :aria-label="`${entry.categoryName}，模型判断：${entry.fineNames.join('、')}`"
                  @mouseenter="hoveredInstance = entry.index"
                  @mouseleave="hoveredInstance = null"
                  @click="openDetail(entry)"
                >
                  <span class="bbox__tag">
                    <i>{{ entry.index }}</i>
                    {{ entry.categoryName }}
                  </span>
                </button>
              </div>
              <div class="preview__topbar">
                <span class="preview__name">{{ currentName }}</span>
                <span class="preview__state" :class="`preview__state--${status}`">
                  <template v-if="status === 'working'">
                    <span class="dot-pulse"></span>
                    识别中
                  </template>
                  <template v-else-if="status === 'done'">识别完成</template>
                  <template v-else-if="status === 'error'">识别失败</template>
                </span>
              </div>
            </div>
            <p v-if="status === 'done' && isConfident" class="preview__legend">
              <span><i class="legend-line"></i>实线框：检测定位的个体</span>
              <span v-if="detected.some((entry) => entry.source === 'region')">
                <i class="legend-line legend-line--dash"></i>虚线框：局部区域推断的大致位置
              </span>
              <span class="preview__legend-tip">点击方框或下方卡片查看详情</span>
            </p>
            <div class="preview__actions">
              <button class="btn btn--ghost" type="button" :disabled="status === 'working'" @click="fileInput?.click()">
                <AppIcon name="image" :size="16" />
                更换照片
              </button>
              <button
                v-if="status === 'done' || status === 'error'"
                class="btn btn--ghost"
                type="button"
                @click="retry"
              >
                <AppIcon name="refresh" :size="16" />
                重新识别
              </button>
              <button class="btn btn--ghost" type="button" :disabled="status === 'working'" @click="clearImage">
                <AppIcon name="close" :size="16" />
                清除
              </button>
            </div>
          </div>

          <div class="pile-toggle" :class="{ 'is-on': pileMode }">
            <button
              type="button"
              class="switch"
              role="switch"
              :aria-checked="pileMode"
              :disabled="status === 'working'"
              aria-label="多目标识别模式"
              @click="togglePileMode"
            >
              <span class="switch__thumb"></span>
            </button>
            <div class="pile-toggle__text">
              <strong>多目标识别（垃圾堆模式）</strong>
              <small>{{ pileMode ? '已手动开启：强制使用多目标模型，适合垃圾堆、多物品互相遮挡的场景' : '自动：检测到多个互相重叠的垃圾个体时切换到多目标模型，也可手动强制开启' }}</small>
            </div>
          </div>

          <div class="samples">
            <span class="samples__label">没有照片？试试示例：</span>
            <div class="samples__list">
              <button
                v-for="sample in SAMPLE_IMAGES"
                :key="sample.id"
                class="sample-card"
                type="button"
                :disabled="status === 'working'"
                @click="loadSample(sample)"
              >
                <img class="sample-card__thumb" :src="sample.url" alt="" loading="lazy" />
                <span class="sample-card__text">
                  <strong>{{ sample.name }}</strong>
                  <small>{{ sample.hint }}</small>
                </span>
              </button>
            </div>
          </div>

          <input ref="fileInput" class="sr-only" type="file" accept="image/*" @change="handleFileInput" />
          <input
            ref="cameraInput"
            class="sr-only"
            type="file"
            accept="image/*"
            capture="environment"
            @change="handleFileInput"
          />
        </div>

        <!-- 右侧：识别结果 -->
        <div class="result-pane" aria-live="polite">
          <!-- 初始引导 -->
          <div v-if="status === 'idle'" class="guide-panel">
            <h3>识别流程</h3>
            <ol class="steps">
              <li>
                <span class="steps__num">1</span>
                <div>
                  <strong>放入垃圾照片</strong>
                  <p>垃圾堆、垃圾桶或桌面上的一堆废弃物都可以，尽量让物品完整入镜。</p>
                </div>
              </li>
              <li>
                <span class="steps__num">2</span>
                <div>
                  <strong>本地 AI 模型分析</strong>
                  <p>单物品默认走单物品识别路径；检测到多个互相重叠的垃圾个体时自动切换到多目标识别路径。两条路径都用 267 类中文垃圾数据集训练的模型判断所属大类（可回收物 / 有害垃圾 / 厨余垃圾 / 其他垃圾），并保留细类参考。</p>
                </div>
              </li>
              <li>
                <span class="steps__num">3</span>
                <div>
                  <strong>查看个体位置与投放建议</strong>
                  <p>在照片上框出每个垃圾个体，列出所属大类、占比与投放要求，点击可查看细类参考详情。</p>
                </div>
              </li>
            </ol>
            <div class="tips-box">
              <AppIcon name="bulb" :size="17" />
              <div>
                <strong>拍摄小技巧</strong>
                <p>光线充足、避免逆光；把不同种类的垃圾稍微摊开、不要互相遮挡，识别会更准确。</p>
              </div>
            </div>
            <p class="model-note">
              <AppIcon name="info" :size="14" />
              首次识别需联网下载约 280MB 单物品识别模型，多目标识别模型（约 190MB）会在识别垃圾堆时按需加载；模型会缓存在浏览器中，图片全程不离开本机。
            </p>
          </div>

          <!-- 加载 / 分析中 -->
          <div v-else-if="status === 'working'" class="progress-panel">
            <div class="progress-panel__icon">
              <AppIcon name="scan" :size="28" />
            </div>
            <h3>{{ isModelLoading ? '正在加载本地识别模型' : '正在分析画面中的垃圾' }}</h3>
            <p class="progress-panel__detail">{{ progress.detail }}</p>
            <div class="progress-bar" :class="{ 'progress-bar--full': progress.percent >= 100 }">
              <span :style="{ width: `${Math.max(4, progress.percent)}%` }"></span>
            </div>
            <div class="progress-meta">
              <span>{{ isModelLoading ? '模型加载完成后会缓存在浏览器中' : '图片不会上传，全部在本机完成' }}</span>
              <strong>{{ progress.percent }}%</strong>
            </div>
            <ol class="mini-steps">
              <li :class="{ 'is-done': progress.percent >= 100, 'is-active': isModelLoading }">
                <AppIcon :name="progress.percent >= 100 ? 'check' : 'refresh'" :size="14" />
                加载识别模型
              </li>
              <li :class="{ 'is-active': progress.percent >= 100 }">
                <AppIcon name="image" :size="14" />
                提取图片特征
              </li>
              <li :class="{ 'is-active': progress.percent >= 100 }">
                <AppIcon name="layers" :size="14" />
                检测个体并判断所属大类
              </li>
            </ol>
          </div>

          <!-- 加载失败 -->
          <div v-else-if="status === 'error'" class="empty-panel">
            <div class="empty-panel__icon empty-panel__icon--warn">
              <AppIcon name="hazard" :size="28" />
            </div>
            <h3>识别没有完成</h3>
            <p>{{ errorMessage }}</p>
            <button class="btn btn--primary" type="button" @click="retry">
              <AppIcon name="refresh" :size="16" />
              重试
            </button>
          </div>

          <!-- 识别完成 -->
          <div v-else-if="status === 'done'" class="results">
            <template v-if="!isConfident">
              <div class="empty-panel">
                <div class="empty-panel__icon">
                  <AppIcon :name="isNotGarbageScene ? 'shield' : 'search'" :size="28" />
                </div>
                <h3>{{ isNotGarbageScene ? '画面里没有发现垃圾' : '没有识别到明显的垃圾' }}</h3>
                <p v-if="isNotGarbageScene">
                  这张照片更像是风景、人物、动物或其他非垃圾场景。如果画面中确实有垃圾，请换一张垃圾占据主体、更清晰的照片再试试。
                </p>
                <p v-else>
                  物品可能太小、光线太暗或被遮挡。换一张更清晰、垃圾占据画面主体的照片再试试，也可以把识别灵敏度调到“宽松”。
                </p>
                <div class="empty-panel__actions">
                  <button class="btn btn--primary" type="button" @click="retry">
                    <AppIcon name="refresh" :size="16" />
                    再试一次
                  </button>
                  <button class="btn btn--ghost" type="button" @click="clearImage">换一张照片</button>
                </div>
              </div>
            </template>

            <template v-else>
              <div class="results__head">
                <div>
                  <p class="results__eyebrow">
                    个体识别结果
                    <span v-if="pileBadgeText" class="pile-badge" :class="{ 'pile-badge--single': !pileActive }">{{ pileBadgeText }}</span>
                  </p>
                  <h3 class="results__title">
                    画面中定位到 <em>{{ detected.length }}</em> 个垃圾个体
                  </h3>
                  <p class="results__sub">
                    涉及 {{ categoryNames }} · 耗时 {{ ((analysis?.elapsedMs || 0) / 1000).toFixed(1) }} 秒
                  </p>
                </div>
              </div>

              <div class="sensitivity">
                <div class="sensitivity__head">
                  <span>识别灵敏度</span>
                  <small>{{ sensitivityHint }}</small>
                </div>
                <div class="segmented" role="group" aria-label="识别灵敏度">
                  <button
                    v-for="level in SENSITIVITY_LEVELS"
                    :key="level.key"
                    type="button"
                    :class="{ 'is-active': sensitivity === level.key }"
                    @click="sensitivity = level.key"
                  >
                    {{ level.label }}
                  </button>
                </div>
              </div>

              <ul class="detected-list">
                <li v-for="entry in detected" :key="entry.index" :class="`tone-${entry.category}`">
                  <button
                    class="detected-card"
                    :class="{ 'is-hover': hoveredInstance === entry.index }"
                    type="button"
                    @mouseenter="hoveredInstance = entry.index"
                    @mouseleave="hoveredInstance = null"
                    @click="openDetail(entry)"
                  >
                    <span class="detected-card__bar" aria-hidden="true"></span>
                    <span class="detected-card__main">
                      <span class="detected-card__top">
                        <span class="detected-card__index">{{ entry.index }}</span>
                        <strong class="detected-card__name">{{ entry.categoryName }}</strong>
                        <span class="detected-card__percent">{{ formatPercent(entry.share) }}</span>
                      </span>
                      <span class="detected-card__meter" aria-hidden="true">
                        <span :style="{ width: barWidth(entry.share) }"></span>
                      </span>
                      <span class="detected-card__fine">模型判断：{{ entry.fineNames.join(' / ') }}</span>
                      <span class="detected-card__tip">{{ entry.tip }}</span>
                    </span>
                    <AppIcon class="detected-card__chevron" name="chevron" :size="18" />
                  </button>
                </li>
              </ul>

              <details v-if="lowConfidence.length" class="lowconf">
                <summary>更多可能（低置信，{{ lowConfidence.length }} 项）</summary>
                <ul class="lowconf__list">
                  <li v-for="entry in lowConfidence" :key="entry.item.id" :class="`tone-${entry.category}`">
                    <span class="lowconf__cat">{{ entry.categoryName }}</span>
                    <span class="lowconf__name">{{ entry.fineName }}</span>
                    <span class="lowconf__ratio">{{ formatPercent(entry.ratio) }}</span>
                  </li>
                </ul>
                <p class="lowconf__tip">低置信候选未在照片上标框，仅供参考；被遮挡、过小或堆叠在下面的物品可能出现在这里。</p>
              </details>

              <div class="breakdown">
                <div class="breakdown__head">
                  <h4>大类分布</h4>
                  <small>按各垃圾个体的相对权重计算</small>
                </div>
                <div class="breakdown__bar" aria-hidden="true">
                  <span
                    v-for="entry in categoryBreakdown"
                    :key="entry.key"
                    :class="`seg tone-${entry.key}`"
                    :style="{ width: `${Math.max(2, entry.share * 100)}%` }"
                  ></span>
                </div>
                <ul class="breakdown__legend">
                  <li v-for="entry in categoryBreakdown" :key="entry.key" :class="`tone-${entry.key}`">
                    <span class="breakdown__dot" aria-hidden="true"></span>
                    <span class="breakdown__name">{{ CATEGORIES[entry.key].name }}</span>
                    <span class="breakdown__count">{{ entry.count }} 个</span>
                    <span class="breakdown__share">{{ Math.round(entry.share * 100) }}%</span>
                  </li>
                </ul>
              </div>

              <p class="results__disclaimer">
                <AppIcon name="info" :size="14" />
                实线框为检测定位的垃圾个体，虚线框为通过局部区域推断的大致位置；百分比是各垃圾个体之间的相对权重（证据占比），「模型判断」为细类参考。结果仅供参考，被遮挡、过小或外形特殊的物品可能漏识或误判，投放前请结合实际情况判断。
              </p>
            </template>
          </div>
        </div>
      </div>

      <transition name="toast">
        <div v-if="notice" class="toast" role="alert">
          <AppIcon name="info" :size="16" />
          {{ notice }}
        </div>
      </transition>
    </div>
  </section>
</template>

<style scoped>
.privacy-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 14px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--brand-dark);
  background: var(--brand-soft);
  border: 1px solid #cfe5da;
}

.workbench {
  display: grid;
  grid-template-columns: minmax(0, 1.02fr) minmax(0, 0.98fr);
  gap: 20px;
  align-items: start;
}

.upload-pane,
.result-pane {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  padding: 22px;
}

.upload-pane {
  display: grid;
  gap: 16px;
}

/* 上传区 */
.dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 330px;
  padding: 32px 24px;
  text-align: center;
  border: 1.5px dashed #bdd4c8;
  border-radius: 20px;
  background:
    radial-gradient(360px 180px at 50% 0%, #eef7f2 0%, transparent 80%),
    #fafcfa;
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    background 0.2s ease,
    transform 0.2s ease;
}

.dropzone:hover,
.dropzone--active {
  border-color: var(--brand);
  background:
    radial-gradient(360px 180px at 50% 0%, #e3f3ea 0%, transparent 80%),
    #f6fbf8;
}

.dropzone--active {
  transform: scale(0.995);
}

.dropzone__icon {
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  border-radius: 20px;
  color: var(--brand);
  background: #fff;
  box-shadow: 0 14px 28px -18px rgba(15, 90, 64, 0.7);
}

.dropzone h3 {
  font-size: 18px;
  font-weight: 700;
}

.dropzone p {
  max-width: 340px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-soft);
}

.dropzone__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-top: 6px;
}

.dropzone__hint {
  font-size: 12px !important;
  color: var(--ink-mute) !important;
}

/* 预览 */
.preview {
  display: grid;
  gap: 12px;
}

.preview__frame {
  position: relative;
  overflow: hidden;
  border-radius: 20px;
  background: #0c1f17;
  width: fit-content;
  max-width: 100%;
  margin: 0 auto;
  line-height: 0;
}

.preview__frame img {
  display: block;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 540px;
}

.bbox-layer {
  position: absolute;
  inset: 0;
  z-index: 2;
}

.bbox {
  position: absolute;
  display: block;
  padding: 0;
  border: 2px solid var(--tone);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.6),
    inset 0 0 0 1px rgba(255, 255, 255, 0.16);
  transition:
    background 0.2s ease,
    box-shadow 0.2s ease;
  cursor: pointer;
}

.bbox:hover,
.bbox.is-hover {
  z-index: 3;
  background: rgba(255, 255, 255, 0.16);
  box-shadow:
    0 0 0 2px #fff,
    0 0 0 4px var(--tone);
}

.bbox--region {
  border-style: dashed;
  background: rgba(255, 255, 255, 0.02);
}

.bbox--tag-bottom .bbox__tag {
  top: auto;
  bottom: 0;
  border-radius: 0 10px 0 10px;
}

.bbox__tag {
  position: absolute;
  top: 0;
  left: 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px 3px 4px;
  border-radius: 8px 0 10px 0;
  background: var(--tone);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.35;
  white-space: nowrap;
  box-shadow: 0 4px 10px -6px rgba(0, 0, 0, 0.65);
}

.bbox__tag i {
  display: inline-grid;
  place-items: center;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.26);
  font-size: 10px;
  font-style: normal;
}

.preview__legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.preview__legend span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.legend-line {
  display: inline-block;
  width: 15px;
  height: 0;
  border-top: 2px solid var(--brand);
}

.legend-line--dash {
  border-top-style: dashed;
}

.preview__legend-tip {
  margin-left: auto;
  color: var(--ink-mute);
}

.preview__scan {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 0%, rgba(94, 234, 174, 0.22) 48%, rgba(94, 234, 174, 0.55) 50%, rgba(94, 234, 174, 0.22) 52%, transparent 100%);
  background-size: 100% 220%;
  animation: scan 2.2s linear infinite;
  pointer-events: none;
}

@keyframes scan {
  0% {
    background-position: 0 -120%;
  }
  100% {
    background-position: 0 120%;
  }
}

.preview__topbar {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
  z-index: 4;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.preview__name {
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 6px 11px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: #fff;
  background: rgba(8, 24, 17, 0.55);
  backdrop-filter: blur(6px);
}

.preview__state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: #fff;
  background: rgba(8, 24, 17, 0.55);
  backdrop-filter: blur(6px);
}

.preview__state--done {
  background: rgba(22, 105, 75, 0.88);
}

.preview__state--error {
  background: rgba(189, 58, 44, 0.9);
}

.dot-pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #6ff0b8;
  animation: pulse 1.1s ease-in-out infinite;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 0.35;
    transform: scale(0.85);
  }
  50% {
    opacity: 1;
    transform: scale(1.15);
  }
}

.preview__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.preview__actions .btn {
  padding: 9px 14px;
  font-size: 13px;
}

/* 示例 */
.samples {
  display: grid;
  gap: 10px;
}

.samples__label {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-mute);
}

.samples__list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.sample-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px;
  text-align: left;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: #fbfcfb;
  transition:
    border-color 0.2s ease,
    background 0.2s ease,
    transform 0.2s ease;
}

.sample-card:hover:not(:disabled) {
  border-color: #b3d3c3;
  background: #f3faf6;
  transform: translateY(-1px);
}

.sample-card:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.sample-card__thumb {
  width: 56px;
  height: 56px;
  flex: none;
  border-radius: 10px;
  object-fit: cover;
  background: #e6efe9;
}

.sample-card__text {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.sample-card__text strong {
  font-size: 13px;
  font-weight: 600;
}

.sample-card__text small {
  font-size: 11px;
  color: var(--ink-mute);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 结果区：初始引导 */
.result-pane {
  min-height: 100%;
}

.guide-panel h3 {
  font-size: 16px;
  margin-bottom: 16px;
}

.steps {
  display: grid;
  gap: 14px;
}

.steps li {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.steps__num {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  font-size: 13px;
  font-weight: 700;
  color: var(--brand);
  background: var(--brand-soft);
}

.steps strong {
  display: block;
  font-size: 14px;
  margin-bottom: 3px;
}

.steps p {
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--ink-soft);
}

.tips-box {
  display: flex;
  gap: 10px;
  margin-top: 18px;
  padding: 14px 16px;
  border-radius: 14px;
  background: #f6f9f4;
  border: 1px solid #e6ede3;
  color: var(--ink-soft);
}

.tips-box svg {
  flex: none;
  margin-top: 2px;
  color: var(--brand);
}

.tips-box strong {
  display: block;
  font-size: 13px;
  color: var(--ink);
  margin-bottom: 2px;
}

.tips-box p {
  font-size: 12.5px;
  line-height: 1.7;
}

.model-note {
  display: flex;
  gap: 7px;
  align-items: flex-start;
  margin-top: 14px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--ink-mute);
}

.model-note svg {
  flex: none;
  margin-top: 2px;
}

/* 进度 */
.progress-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 360px;
  padding: 24px 12px;
  text-align: center;
}

.progress-panel__icon {
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  margin-bottom: 16px;
  border-radius: 20px;
  color: var(--brand);
  background: var(--brand-soft);
  animation: float 1.8s ease-in-out infinite;
}

@keyframes float {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-5px);
  }
}

.progress-panel h3 {
  font-size: 18px;
  font-weight: 700;
}

.progress-panel__detail {
  margin-top: 8px;
  font-size: 13px;
  color: var(--ink-soft);
}

.progress-bar {
  width: min(360px, 100%);
  height: 8px;
  margin-top: 20px;
  border-radius: 999px;
  background: #e8efea;
  overflow: hidden;
}

.progress-bar span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #2f9d70, #16694b);
  transition: width 0.3s ease;
}

.progress-bar--full span {
  animation: shimmer 1.2s ease-in-out infinite;
}

@keyframes shimmer {
  0%,
  100% {
    opacity: 0.65;
  }
  50% {
    opacity: 1;
  }
}

.progress-meta {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  width: min(360px, 100%);
  margin-top: 10px;
  font-size: 12px;
  color: var(--ink-mute);
}

.progress-meta strong {
  color: var(--brand);
}

.mini-steps {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 26px;
}

.mini-steps li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--ink-mute);
  background: #f4f6f4;
  border: 1px solid transparent;
}

.mini-steps li.is-active {
  color: var(--brand-dark);
  background: var(--brand-soft);
  border-color: #cfe5da;
}

.mini-steps li.is-done {
  color: var(--brand);
}

/* 空状态 */
.empty-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 360px;
  padding: 24px 16px;
  text-align: center;
}

.empty-panel__icon {
  display: grid;
  place-items: center;
  width: 62px;
  height: 62px;
  margin-bottom: 16px;
  border-radius: 20px;
  color: var(--ink-soft);
  background: #eef3ef;
}

.empty-panel__icon--warn {
  color: var(--c-hazardous);
  background: var(--c-hazardous-bg);
}

.empty-panel h3 {
  font-size: 18px;
  font-weight: 700;
}

.empty-panel p {
  max-width: 380px;
  margin-top: 8px;
  font-size: 13px;
  line-height: 1.75;
  color: var(--ink-soft);
}

.empty-panel .btn {
  margin-top: 18px;
}

.empty-panel__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

/* 结果列表 */
.results {
  display: grid;
  gap: 16px;
}

.results__eyebrow {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: var(--ink-mute);
}

.results__title {
  margin-top: 4px;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.results__title em {
  font-style: normal;
  color: var(--brand);
}

.results__sub {
  margin-top: 6px;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.sensitivity {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 14px;
  background: #f6f9f6;
  border: 1px solid #e8eeea;
}

.sensitivity__head {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.sensitivity__head span {
  font-size: 12.5px;
  font-weight: 700;
}

.sensitivity__head small {
  font-size: 11.5px;
  color: var(--ink-mute);
}

.segmented {
  display: inline-flex;
  padding: 3px;
  border-radius: 999px;
  background: #e9efeb;
}

.segmented button {
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-soft);
  transition:
    background 0.2s ease,
    color 0.2s ease,
    box-shadow 0.2s ease;
}

.segmented button.is-active {
  color: var(--brand-dark);
  background: #fff;
  box-shadow: 0 4px 12px -6px rgba(10, 50, 35, 0.45);
}

.detected-list {
  display: grid;
  gap: 10px;
}

.detected-card {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 13px 12px 13px 16px;
  text-align: left;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: #fff;
  overflow: hidden;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.2s ease;
}

.detected-card:hover,
.detected-card.is-hover {
  border-color: var(--tone);
  box-shadow: 0 12px 26px -20px var(--tone);
  transform: translateY(-1px);
}

.detected-card__index {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 7px;
  background: var(--tone);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
}

.detected-card__bar {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  background: var(--tone);
}

.detected-card__main {
  display: grid;
  gap: 7px;
  flex: 1;
  min-width: 0;
}

.detected-card__top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.detected-card__name {
  font-size: 15px;
  font-weight: 700;
}

.detected-card__percent {
  margin-left: auto;
  font-size: 15px;
  font-weight: 700;
  color: var(--tone);
  font-variant-numeric: tabular-nums;
}

.detected-card__meter {
  display: block;
  height: 5px;
  border-radius: 999px;
  background: #eef2ef;
  overflow: hidden;
}

.detected-card__meter span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--tone);
  opacity: 0.85;
  transition: width 0.35s ease;
}

.detected-card__fine {
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-mute);
}

.detected-card__tip {
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.detected-card__chevron {
  flex: none;
  align-self: center;
  color: var(--ink-mute);
  transition: transform 0.2s ease;
}

.detected-card:hover .detected-card__chevron {
  transform: translateX(2px);
  color: var(--tone);
}

.breakdown {
  padding: 14px 14px 12px;
  border-radius: 16px;
  background: #fafbfa;
  border: 1px solid var(--line);
}

.breakdown__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.breakdown__head h4 {
  font-size: 13.5px;
  font-weight: 700;
}

.breakdown__head small {
  font-size: 11.5px;
  color: var(--ink-mute);
}

.breakdown__bar {
  display: flex;
  gap: 3px;
  height: 10px;
  border-radius: 999px;
  overflow: hidden;
  background: #edf1ee;
}

.breakdown__bar .seg {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--tone);
}

.breakdown__legend {
  display: grid;
  gap: 6px;
  margin-top: 12px;
}

.breakdown__legend li {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
}

.breakdown__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--tone);
}

.breakdown__name {
  font-weight: 600;
}

.breakdown__count {
  color: var(--ink-mute);
  font-size: 12px;
}

.breakdown__share {
  margin-left: auto;
  font-weight: 700;
  color: var(--tone);
  font-variant-numeric: tabular-nums;
}

.results__disclaimer {
  display: flex;
  gap: 7px;
  align-items: flex-start;
  font-size: 11.5px;
  line-height: 1.65;
  color: var(--ink-mute);
}

.results__disclaimer svg {
  flex: none;
  margin-top: 2px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.toast {
  position: fixed;
  left: 50%;
  bottom: 28px;
  z-index: 80;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  transform: translateX(-50%);
  padding: 11px 18px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 500;
  color: #fff;
  background: rgba(14, 38, 28, 0.92);
  box-shadow: var(--shadow-float);
}

.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 0.25s ease,
    transform 0.25s ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}

@media (max-width: 920px) {
  .workbench {
    grid-template-columns: 1fr;
  }

  .result-pane {
    min-height: auto;
  }
}

@media (max-width: 560px) {
  .upload-pane,
  .result-pane {
    padding: 16px;
  }

  .dropzone {
    min-height: 260px;
    padding: 26px 16px;
  }

  .samples__list {
    grid-template-columns: 1fr;
  }

  .privacy-pill {
    font-size: 11.5px;
  }

  .result-pane .empty-panel,
  .result-pane .progress-panel {
    min-height: 280px;
  }
}

.pile-toggle {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 14px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
}

.pile-toggle.is-on {
  border-color: var(--brand);
  background: var(--brand-soft);
}

.pile-toggle__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pile-toggle__text strong {
  font-size: 13px;
  color: var(--ink);
}

.pile-toggle__text small {
  font-size: 11.5px;
  color: var(--ink-mute);
  line-height: 1.4;
}

.switch {
  position: relative;
  flex: none;
  width: 40px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: #cbd5cf;
  cursor: pointer;
  transition: background 0.18s ease;
}

.switch:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.pile-toggle.is-on .switch {
  background: var(--brand);
}

.switch__thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  transition: transform 0.18s ease;
}

.pile-toggle.is-on .switch__thumb {
  transform: translateX(18px);
}

.pile-badge {
  display: inline-flex;
  align-items: center;
  margin-left: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 11px;
  font-weight: 600;
  vertical-align: middle;
}

.pile-badge--single {
  background: #eef3ef;
  color: var(--ink-soft);
}

.lowconf {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px dashed var(--line);
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.7);
}

.lowconf summary {
  cursor: pointer;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-soft);
}

.lowconf__list {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.lowconf__list li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--tone-bg);
  color: var(--tone);
  font-size: 11.5px;
}

.lowconf__name {
  font-weight: 600;
}

.lowconf__ratio {
  opacity: 0.75;
  font-variant-numeric: tabular-nums;
}

.lowconf__tip {
  margin: 8px 0 0;
  font-size: 11px;
  color: var(--ink-mute);
  line-height: 1.5;
}
</style>
