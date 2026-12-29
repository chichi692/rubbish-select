<script setup>
import { computed } from 'vue';
import { CATEGORIES } from '../data/wasteItems.js';

const props = defineProps({
  category: { type: String, required: true },
  showShort: { type: Boolean, default: false },
});

const meta = computed(() => CATEGORIES[props.category]);
</script>

<template>
  <span class="badge" :class="`tone-${category}`">
    <span class="badge__dot" aria-hidden="true"></span>
    {{ meta.name }}
    <span v-if="showShort && meta.short" class="badge__short">{{ meta.short }}</span>
  </span>
</template>

<style scoped>
.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--tone-bg);
  color: var(--tone);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}

.badge__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.badge__short {
  font-weight: 500;
  opacity: 0.7;
  border-left: 1px solid currentColor;
  padding-left: 6px;
}
</style>
