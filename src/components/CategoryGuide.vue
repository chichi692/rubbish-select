<script setup>
import { CATEGORIES, CATEGORY_COUNTS, CATEGORY_ORDER, ITEM_BY_NAME } from '../data/wasteItems.js';
import AppIcon from './AppIcon.vue';

const emit = defineEmits(['open-item']);

const categories = CATEGORY_ORDER.map((key) => ({
  ...CATEGORIES[key],
  count: CATEGORY_COUNTS[key],
  sampleItems: CATEGORIES[key].samples.map((name) => ITEM_BY_NAME.get(name)).filter(Boolean),
}));

function openSample(item) {
  emit('open-item', { item });
}
</script>

<template>
  <section id="guide" class="section">
    <div class="container">
      <div class="section-head">
        <div>
          <span class="eyebrow"><AppIcon name="layers" :size="14" /> FOUR CATEGORIES</span>
          <h2 class="section-title">四大分类指南</h2>
          <p class="section-desc">投放前先看大类：不同颜色的垃圾桶接收的垃圾不同，记住每类的边界能少踩很多坑。</p>
        </div>
      </div>

      <div class="guide-grid">
        <article v-for="category in categories" :key="category.key" class="guide-card" :class="`tone-${category.key}`">
          <header class="guide-card__head">
            <span class="guide-card__icon">
              <AppIcon :name="category.icon" :size="24" />
            </span>
            <div>
              <h3>{{ category.name }}</h3>
              <p class="guide-card__meta">{{ category.short }} · 收录 {{ category.count }} 种</p>
            </div>
            <span class="guide-card__tagline">{{ category.tagline }}</span>
          </header>

          <p class="guide-card__desc">{{ category.desc }}</p>

          <ul class="guide-card__rules">
            <li v-for="rule in category.rules" :key="rule">
              <AppIcon name="check" :size="14" :stroke-width="2.2" />
              <span>{{ rule }}</span>
            </li>
          </ul>

          <div class="guide-card__samples">
            <button
              v-for="item in category.sampleItems"
              :key="item.id"
              type="button"
              class="sample-chip"
              @click="openSample(item)"
            >
              {{ item.name }}
            </button>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.guide-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}

.guide-card {
  position: relative;
  padding: 24px;
  border-radius: var(--radius-lg);
  background:
    radial-gradient(360px 160px at 0% 0%, var(--tone-bg) 0%, transparent 85%),
    var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.guide-card::before {
  content: '';
  position: absolute;
  left: 0;
  top: 24px;
  bottom: 24px;
  width: 4px;
  border-radius: 0 999px 999px 0;
  background: var(--tone);
}

.guide-card__head {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.guide-card__icon {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border-radius: 15px;
  color: var(--tone);
  background: #fff;
  box-shadow: 0 10px 22px -14px var(--tone);
}

.guide-card__head h3 {
  font-size: 18px;
  font-weight: 700;
}

.guide-card__meta {
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-mute);
}

.guide-card__tagline {
  margin-left: auto;
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--tone);
  background: var(--tone-bg);
}

.guide-card__desc {
  margin-top: 14px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--ink-soft);
}

.guide-card__rules {
  display: grid;
  gap: 8px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px dashed var(--line);
}

.guide-card__rules li {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-size: 13px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.guide-card__rules svg {
  flex: none;
  margin-top: 3px;
  color: var(--tone);
}

.guide-card__samples {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}

.sample-chip {
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.8);
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-soft);
  transition:
    color 0.2s ease,
    border-color 0.2s ease,
    background 0.2s ease;
}

.sample-chip:hover {
  color: var(--tone);
  border-color: var(--tone);
  background: var(--tone-bg);
}

@media (max-width: 860px) {
  .guide-grid {
    grid-template-columns: 1fr;
  }
}
</style>
