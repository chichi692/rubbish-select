<script setup>
import { CONFUSION_PAIRS, ITEM_BY_NAME } from '../data/wasteItems.js';
import AppIcon from './AppIcon.vue';
import CategoryBadge from './CategoryBadge.vue';

const emit = defineEmits(['open-item']);

const pairs = CONFUSION_PAIRS.map((pair) => ({
  a: ITEM_BY_NAME.get(pair.a),
  b: ITEM_BY_NAME.get(pair.b),
  reason: pair.reason,
})).filter((pair) => pair.a && pair.b);

function openItem(item) {
  emit('open-item', { item });
}
</script>

<template>
  <section id="confusion" class="section">
    <div class="container">
      <div class="section-head">
        <div>
          <span class="eyebrow"><AppIcon name="swap" :size="14" /> EASY TO CONFUSE</span>
          <h2 class="section-title">容易分错的 {{ pairs.length }} 组垃圾</h2>
          <p class="section-desc">名字很像、材质不同，分类可能完全相反。对照着看，一眼分清。</p>
        </div>
      </div>

      <div class="confusion-grid">
        <article v-for="(pair, index) in pairs" :key="index" class="confusion-card">
          <div class="confusion-card__pair">
            <button class="pair-item" :class="`tone-${pair.a.category}`" type="button" @click="openItem(pair.a)">
              <strong>{{ pair.a.name }}</strong>
              <CategoryBadge :category="pair.a.category" />
            </button>
            <span class="pair-vs" aria-hidden="true">
              <AppIcon name="swap" :size="14" />
              VS
            </span>
            <button class="pair-item" :class="`tone-${pair.b.category}`" type="button" @click="openItem(pair.b)">
              <strong>{{ pair.b.name }}</strong>
              <CategoryBadge :category="pair.b.category" />
            </button>
          </div>
          <p class="confusion-card__reason">{{ pair.reason }}</p>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.confusion-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.confusion-card {
  padding: 18px;
  border-radius: var(--radius);
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-card);
}

.confusion-card__pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 10px;
}

.pair-item {
  display: grid;
  justify-items: center;
  gap: 7px;
  padding: 12px 8px;
  border-radius: 14px;
  background: var(--tone-bg);
  border: 1px solid transparent;
  transition:
    border-color 0.2s ease,
    transform 0.2s ease;
}

.pair-item:hover {
  border-color: var(--tone);
  transform: translateY(-1px);
}

.pair-item strong {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.pair-vs {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: var(--ink-mute);
}

.confusion-card__reason {
  margin-top: 12px;
  font-size: 12.5px;
  line-height: 1.75;
  color: var(--ink-soft);
}

@media (max-width: 860px) {
  .confusion-grid {
    grid-template-columns: 1fr;
  }
}
</style>
