<script setup>
import { ref } from 'vue';
import AppIcon from './components/AppIcon.vue';
import CategoryGuide from './components/CategoryGuide.vue';
import ConfusionSection from './components/ConfusionSection.vue';
import ImageRecognizer from './components/ImageRecognizer.vue';
import ItemModal from './components/ItemModal.vue';
import WasteSearch from './components/WasteSearch.vue';
import { WASTE_ITEMS } from './data/wasteItems.js';

const navLinks = [
  { href: '#recognize', label: '图片识别' },
  { href: '#search', label: '种类查询' },
  { href: '#guide', label: '分类指南' },
  { href: '#confusion', label: '易混淆对照' },
];

const stats = [
  { value: `${WASTE_ITEMS.length}`, unit: '种', label: '常见垃圾物品' },
  { value: '4', unit: '大类', label: '可回收 / 有害 / 厨余 / 其他' },
  { value: '个体', unit: '定位', label: '框出每个垃圾的位置' },
  { value: '本地', unit: '运行', label: '图片不上传服务器' },
];

const modal = ref(null);

function openItem(payload) {
  if (!payload?.item) return;
  modal.value = payload;
}

function closeModal() {
  modal.value = null;
}

function switchModalItem(item) {
  modal.value = { item };
}
</script>

<template>
  <div class="app">
    <header class="site-header">
      <div class="container site-header__inner">
        <a class="brand" href="#top" aria-label="分得清 首页">
          <span class="brand__mark">
            <AppIcon name="leaf" :size="19" />
          </span>
          <span class="brand__text">
            <strong>分得清</strong>
            <small>垃圾识别系统</small>
          </span>
        </a>

        <nav class="nav" aria-label="页面导航">
          <a v-for="link in navLinks" :key="link.href" :href="link.href">{{ link.label }}</a>
        </nav>

        <a class="header-cta" href="#recognize">
          <AppIcon name="camera" :size="15" />
          开始识别
        </a>
      </div>
    </header>

    <main id="top">
      <section class="hero">
        <div class="container hero__inner">
          <span class="hero__badge">
            <AppIcon name="spark" :size="14" />
            浏览器本地 AI · 零样本识别
          </span>
          <h1 class="hero__title">
            一堆垃圾，<span class="hero__highlight">一眼分清</span>是什么
          </h1>
          <p class="hero__desc">
            上传或拍摄一张垃圾堆照片，系统会框出画面里的每一个垃圾个体，判断它属于可回收物、有害垃圾、厨余垃圾还是其他垃圾，并给出细类参考和对应的投放建议。
          </p>
          <div class="hero__stats">
            <div v-for="stat in stats" :key="stat.label" class="stat">
              <p class="stat__value">
                {{ stat.value }}<span v-if="stat.unit">{{ stat.unit }}</span>
              </p>
              <p class="stat__label">{{ stat.label }}</p>
            </div>
          </div>
        </div>
      </section>

      <ImageRecognizer @open-item="openItem" />
      <WasteSearch @open-item="openItem" />
      <CategoryGuide @open-item="openItem" />
      <ConfusionSection @open-item="openItem" />
    </main>

    <footer class="site-footer">
      <div class="container site-footer__inner">
        <div class="site-footer__brand">
          <span class="brand__mark brand__mark--small">
            <AppIcon name="leaf" :size="16" />
          </span>
          <div>
            <strong>分得清 · 垃圾识别系统</strong>
            <p>基于浏览器端 CLIP 零样本模型，图片只在本地处理；分类标准参考通用四分类，各地细则可能略有不同，请以当地规定为准。</p>
          </div>
        </div>
        <div class="site-footer__tips">
          <span><AppIcon name="shield" :size="14" /> 隐私安全</span>
          <span><AppIcon name="layers" :size="14" /> {{ WASTE_ITEMS.length }} 种物品</span>
          <span><AppIcon name="bulb" :size="14" /> 结果仅供参考</span>
        </div>
      </div>
    </footer>

    <ItemModal
      v-if="modal"
      :item="modal.item"
      :match-label="modal.matchLabel || ''"
      @close="closeModal"
      @select="switchModalItem"
    />
  </div>
</template>

<style scoped>
.site-header {
  position: sticky;
  top: 0;
  z-index: 40;
  background: rgba(243, 245, 241, 0.82);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid rgba(212, 222, 214, 0.7);
}

.site-header__inner {
  display: flex;
  align-items: center;
  gap: 20px;
  height: 68px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.brand__mark {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  color: #d9f5e5;
  background: linear-gradient(145deg, #155f45, #0b3d2b);
  box-shadow: 0 10px 20px -12px rgba(11, 61, 43, 0.9);
}

.brand__mark--small {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  flex: none;
}

.brand__text {
  display: grid;
  line-height: 1.2;
}

.brand__text strong {
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.02em;
}

.brand__text small {
  font-size: 11px;
  color: var(--ink-mute);
}

.nav {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

.nav a {
  padding: 8px 13px;
  border-radius: 999px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-soft);
  transition:
    color 0.2s ease,
    background 0.2s ease;
}

.nav a:hover {
  color: var(--brand-dark);
  background: rgba(22, 105, 75, 0.08);
}

.header-cta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 9px 15px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  background: var(--brand);
  transition: background 0.2s ease;
}

.header-cta:hover {
  background: var(--brand-dark);
}

.hero {
  position: relative;
  overflow: hidden;
  padding: 56px 0 10px;
}

.hero::before,
.hero::after {
  content: '';
  position: absolute;
  border-radius: 50%;
  filter: blur(10px);
  pointer-events: none;
}

.hero::before {
  width: 420px;
  height: 420px;
  top: -220px;
  left: -120px;
  background: radial-gradient(circle, rgba(178, 222, 199, 0.55) 0%, transparent 70%);
}

.hero::after {
  width: 460px;
  height: 460px;
  top: -260px;
  right: -140px;
  background: radial-gradient(circle, rgba(214, 228, 176, 0.5) 0%, transparent 70%);
}

.hero__inner {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.hero__badge {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 14px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--brand-dark);
  background: rgba(255, 255, 255, 0.75);
  border: 1px solid #d3e5da;
  box-shadow: 0 8px 20px -16px rgba(11, 61, 43, 0.8);
}

.hero__title {
  margin-top: 18px;
  font-size: clamp(32px, 5vw, 50px);
  line-height: 1.16;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.hero__highlight {
  position: relative;
  color: var(--brand);
  white-space: nowrap;
}

.hero__highlight::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 4px;
  height: 10px;
  border-radius: 999px;
  background: linear-gradient(90deg, rgba(126, 205, 163, 0.45), rgba(189, 223, 143, 0.45));
  z-index: -1;
}

.hero__desc {
  max-width: 640px;
  margin-top: 16px;
  font-size: 15px;
  line-height: 1.85;
  color: var(--ink-soft);
}

.hero__stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  width: min(860px, 100%);
  margin-top: 28px;
}

.stat {
  padding: 14px 12px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid rgba(224, 232, 226, 0.9);
  backdrop-filter: blur(6px);
}

.stat__value {
  font-size: 20px;
  font-weight: 800;
  color: var(--brand-dark);
  line-height: 1.2;
}

.stat__value span {
  margin-left: 3px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-soft);
}

.stat__label {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--ink-mute);
  line-height: 1.5;
}

.site-footer {
  margin-top: 72px;
  padding: 28px 0 36px;
  border-top: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.5);
}

.site-footer__inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
}

.site-footer__brand {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  max-width: 620px;
}

.site-footer__brand strong {
  font-size: 14px;
  font-weight: 700;
}

.site-footer__brand p {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.75;
  color: var(--ink-mute);
}

.site-footer__tips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.site-footer__tips span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 11px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-soft);
  background: rgba(255, 255, 255, 0.85);
  border: 1px solid var(--line);
}

@media (max-width: 820px) {
  .nav {
    display: none;
  }

  .header-cta {
    margin-left: auto;
  }

  .hero {
    padding-top: 40px;
  }

  .hero__stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 480px) {
  .hero__title {
    font-size: 30px;
  }

  .hero__desc {
    font-size: 14px;
  }
}
</style>
