<script setup>
import { computed } from 'vue';

const props = defineProps({
  text: { type: String, required: true },
  keyword: { type: String, default: '' },
});

const parts = computed(() => {
  const terms = props.keyword
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!terms.length || !props.text) return [{ text: props.text, hit: false }];
  const escaped = terms
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(${escaped.join('|')})`, 'gi');
  const lowered = terms.map((term) => term.toLowerCase());
  return props.text
    .split(pattern)
    .filter(Boolean)
    .map((piece) => ({ text: piece, hit: lowered.includes(piece.toLowerCase()) }));
});
</script>

<template>
  <span>
    <template v-for="(part, index) in parts" :key="index">
      <mark v-if="part.hit" class="hit">{{ part.text }}</mark>
      <template v-else>{{ part.text }}</template>
    </template>
  </span>
</template>

<style scoped>
.hit {
  background: #ffe9a8;
  color: inherit;
  border-radius: 4px;
  padding: 0 1px;
}
</style>
