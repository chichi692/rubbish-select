<script setup>
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { CATEGORIES, ITEM_BY_NAME } from '../data/wasteItems.js';
import AppIcon from './AppIcon.vue';
import CategoryBadge from './CategoryBadge.vue';

const props = defineProps({
  item: { type: Object, required: true },
  matchLabel: { type: String, default: '' },
});

const emit = defineEmits(['close', 'select']);

const category = computed(() => CATEGORIES[props.item.category]);
const sampleItems = computed(() =>
  category.value.samples.map((name) => ITEM_BY_NAME.get(name)).filter(Boolean),
);

function handleKeydown(event) {
  if (event.key === 'Escape') emit('close');
}

function pickSample(item) {
  if (item && item.id !== props.item.id) emit('select', item);
}

onMounted(() => {
  document.addEventListener('keydown', handleKeydown);
  document.body.style.overflow = 'hidden';
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeydown);
  document.body.style.overflow = '';
});
</script>

<template>
  <Teleport to="body">
    <div class="modal-root" @click.self="emit('close')">
      <section class="modal" :class="`tone-${item.category}`" role="dialog" aria-modal="true" :aria-label="item.name">
        <button class="modal__close" type="button" aria-label="关闭" @click="emit('close')">
          <AppIcon name="close" :size="18" />
        </button>

        <header class="modal__hero">
          <div class="modal__icon">
            <AppIcon :name="category.icon" :size="30" />
          </div>
          <div>
            <p class="modal__eyebrow">垃圾种类 · {{ category.name }}</p>
            <h2 class="modal__title">{{ item.name }}</h2>
            <div class="modal__meta">
              <CategoryBadge :category="item.category" show-short />
              <span v-if="matchLabel" class="modal__match">{{ matchLabel }}</span>
              <span v-if="item.aliases.length" class="modal__aliases">别名：{{ item.aliases.join('、') }}</span>
            </div>
          </div>
        </header>

        <div class="modal__body">
          <div class="tip-box">
            <AppIcon name="bulb" :size="18" />
            <p>{{ item.tip }}</p>
          </div>

          <div class="modal__section">
            <h3>所属大类：{{ category.name }}</h3>
            <p class="modal__desc">{{ category.desc }}</p>
            <ul class="rules">
              <li v-for="rule in category.rules" :key="rule">
                <AppIcon name="check" :size="15" :stroke-width="2.2" />
                <span>{{ rule }}</span>
              </li>
            </ul>
          </div>

          <div class="modal__section">
            <h3>同类常见物品</h3>
            <div class="sample-list">
              <button
                v-for="sample in sampleItems"
                :key="sample.id"
                type="button"
                class="sample-chip"
                @click="pickSample(sample)"
              >
                {{ sample.name }}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.modal-root {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(11, 32, 23, 0.5);
  backdrop-filter: blur(6px);
}

.modal {
  position: relative;
  width: min(560px, 100%);
  max-height: min(85vh, 780px);
  overflow-y: auto;
  background: var(--surface);
  border-radius: 26px;
  box-shadow: var(--shadow-float);
}

.modal__close {
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 2;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: var(--ink-soft);
  background: rgba(255, 255, 255, 0.7);
  transition:
    background 0.2s ease,
    transform 0.2s ease;
}

.modal__close:hover {
  background: #fff;
  transform: rotate(90deg);
}

.modal__hero {
  display: flex;
  gap: 18px;
  align-items: flex-start;
  padding: 30px 30px 24px;
  background:
    radial-gradient(420px 200px at 20% 0%, var(--tone-bg) 0%, transparent 85%),
    #fbfcfb;
  border-bottom: 1px solid var(--line);
}

.modal__icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 64px;
  height: 64px;
  border-radius: 20px;
  color: var(--tone);
  background: #fff;
  box-shadow: 0 12px 26px -16px var(--tone);
}

.modal__eyebrow {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: var(--ink-mute);
}

.modal__title {
  margin: 6px 0 10px;
  font-size: 30px;
  letter-spacing: -0.01em;
}

.modal__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.modal__match {
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--brand-dark);
  background: rgba(22, 105, 75, 0.1);
}

.modal__aliases {
  font-size: 12px;
  color: var(--ink-mute);
}

.modal__body {
  padding: 24px 30px 30px;
}

.tip-box {
  display: flex;
  gap: 10px;
  padding: 14px 16px;
  border-radius: 14px;
  color: var(--brand-dark);
  background: var(--brand-soft);
  font-size: 13px;
  line-height: 1.75;
}

.tip-box svg {
  flex: none;
  margin-top: 2px;
}

.modal__section {
  margin-top: 24px;
}

.modal__section h3 {
  margin-bottom: 10px;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink-soft);
}

.modal__desc {
  margin-bottom: 14px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--ink-soft);
}

.rules {
  display: grid;
  gap: 9px;
}

.rules li {
  display: flex;
  gap: 9px;
  align-items: flex-start;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-soft);
}

.rules svg {
  flex: none;
  margin-top: 3px;
  color: var(--tone);
}

.sample-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.sample-chip {
  padding: 7px 13px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: #fbfcfb;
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

@media (max-width: 560px) {
  .modal-root {
    padding: 14px;
  }

  .modal__hero {
    padding: 24px 20px 20px;
    gap: 14px;
  }

  .modal__icon {
    width: 52px;
    height: 52px;
    border-radius: 16px;
  }

  .modal__title {
    font-size: 24px;
  }

  .modal__body {
    padding: 20px;
  }
}
</style>
