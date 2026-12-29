<script setup>
import { computed, ref, watch } from 'vue';
import {
  CATEGORIES,
  CATEGORY_COUNTS,
  CATEGORY_ORDER,
  HOT_ITEMS,
  ITEM_BY_NAME,
  WASTE_ITEMS,
} from '../data/wasteItems.js';
import AppIcon from './AppIcon.vue';
import CategoryBadge from './CategoryBadge.vue';
import HighlightText from './HighlightText.vue';

const emit = defineEmits(['open-item']);

const PAGE_SIZE = 18;

const keyword = ref('');
const activeCategory = ref('all');
const expanded = ref(false);

const filters = computed(() => [
  { key: 'all', name: '全部', count: WASTE_ITEMS.length },
  ...CATEGORY_ORDER.map((key) => ({
    key,
    name: CATEGORIES[key].name,
    count: CATEGORY_COUNTS[key],
  })),
]);

const hotItems = computed(() => HOT_ITEMS.map((name) => ITEM_BY_NAME.get(name)).filter(Boolean));

const filtered = computed(() => {
  const term = keyword.value.trim().toLowerCase();
  return WASTE_ITEMS.filter((item) => {
    if (activeCategory.value !== 'all' && item.category !== activeCategory.value) return false;
    if (!term) return true;
    return (
      item.name.toLowerCase().includes(term) ||
      item.aliases.some((alias) => alias.toLowerCase().includes(term)) ||
      (item.en && item.en.toLowerCase().includes(term))
    );
  });
});

const visibleItems = computed(() =>
  expanded.value ? filtered.value : filtered.value.slice(0, PAGE_SIZE),
);

const hasMore = computed(() => filtered.value.length > PAGE_SIZE);

watch([keyword, activeCategory], () => {
  expanded.value = false;
});

function clearKeyword() {
  keyword.value = '';
}

function resetFilters() {
  keyword.value = '';
  activeCategory.value = 'all';
}

function openItem(item) {
  emit('open-item', { item });
}
</script>

<template>
  <section id="search" class="section">
    <div class="container">
      <div class="section-head">
        <div>
          <span class="eyebrow"><AppIcon name="search" :size="14" /> LOOK UP BY NAME</span>
          <h2 class="section-title">按名称查垃圾分类</h2>
          <p class="section-desc">
            已经知道是什么垃圾？输入名称或别名快速查询所属大类和投放要求，共收录 {{ WASTE_ITEMS.length }} 种常见物品。
          </p>
        </div>
      </div>

      <div class="search-card">
        <div class="search-box">
          <AppIcon name="search" :size="18" />
          <input
            v-model="keyword"
            type="search"
            placeholder="输入垃圾名称或别名，例如：电池、塑料瓶、大骨头、快递箱…"
            aria-label="搜索垃圾名称"
          />
          <button v-if="keyword" class="search-box__clear" type="button" aria-label="清空关键词" @click="clearKeyword">
            <AppIcon name="close" :size="15" />
          </button>
        </div>

        <div class="filter-row">
          <div class="filter-chips">
            <button
              v-for="filter in filters"
              :key="filter.key"
              type="button"
              class="filter-chip"
              :class="{ 'is-active': activeCategory === filter.key }"
              @click="activeCategory = filter.key"
            >
              {{ filter.name }}
              <span>{{ filter.count }}</span>
            </button>
          </div>
          <div class="hot-row">
            <span>热门查询</span>
            <button v-for="item in hotItems" :key="item.id" type="button" @click="openItem(item)">
              {{ item.name }}
            </button>
          </div>
        </div>

        <div class="result-meta">
          <span v-if="keyword.trim() || activeCategory !== 'all'">
            找到 <strong>{{ filtered.length }}</strong> 个相关物品
          </span>
          <span v-else>
            共 <strong>{{ filtered.length }}</strong> 种物品，点击卡片查看投放提示
          </span>
          <button v-if="keyword.trim() || activeCategory !== 'all'" type="button" @click="resetFilters">
            重置筛选
          </button>
        </div>

        <div v-if="visibleItems.length" class="item-grid">
          <button
            v-for="item in visibleItems"
            :key="item.id"
            type="button"
            class="item-card"
            :class="`tone-${item.category}`"
            @click="openItem(item)"
          >
            <span class="item-card__top">
              <strong class="item-card__name">
                <HighlightText :text="item.name" :keyword="keyword" />
              </strong>
              <AppIcon class="item-card__chevron" name="chevron" :size="16" />
            </span>
            <CategoryBadge :category="item.category" />
            <span v-if="item.aliases.length" class="item-card__aliases">
              别名：<HighlightText :text="item.aliases.join('、')" :keyword="keyword" />
            </span>
          </button>
        </div>

        <div v-else class="search-empty">
          <div class="search-empty__icon">
            <AppIcon name="search" :size="26" />
          </div>
          <h3>没有找到“{{ keyword.trim() }}”</h3>
          <p>知识库暂时没有收录这个名称，可以换个说法、只输关键词，或者直接上传照片让 AI 识别。</p>
          <div class="search-empty__actions">
            <button class="btn btn--primary" type="button" @click="resetFilters">查看全部 {{ WASTE_ITEMS.length }} 种</button>
            <a class="btn btn--ghost" href="#recognize">
              <AppIcon name="camera" :size="16" />
              去拍照识别
            </a>
          </div>
        </div>

        <div v-if="hasMore" class="more-row">
          <button class="btn btn--ghost" type="button" @click="expanded = !expanded">
            {{ expanded ? '收起列表' : `展开全部 ${filtered.length} 个结果` }}
            <AppIcon name="chevron" :size="15" />
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.search-card {
  padding: 22px;
  border-radius: var(--radius-lg);
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-card);
}

.search-box {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 13px 16px;
  border-radius: 16px;
  background: #f7faf8;
  border: 1px solid var(--line);
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;
}

.search-box:focus-within {
  border-color: var(--brand);
  box-shadow: 0 0 0 3px rgba(22, 105, 75, 0.1);
}

.search-box > svg {
  flex: none;
  color: var(--ink-mute);
}

.search-box input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: 14.5px;
}

.search-box input::-webkit-search-cancel-button {
  display: none;
}

.search-box input::placeholder {
  color: var(--ink-mute);
}

.search-box__clear {
  display: grid;
  place-items: center;
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  color: var(--ink-soft);
  background: #e8efea;
  transition:
    background 0.2s ease,
    color 0.2s ease;
}

.search-box__clear:hover {
  color: var(--brand-dark);
  background: #d9e8df;
}

.filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
}

.filter-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 13px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: #fff;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-soft);
  transition:
    color 0.2s ease,
    border-color 0.2s ease,
    background 0.2s ease;
}

.filter-chip span {
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-mute);
}

.filter-chip:hover {
  border-color: #b9d6c8;
  color: var(--brand);
}

.filter-chip.is-active {
  color: #fff;
  background: var(--brand);
  border-color: var(--brand);
}

.filter-chip.is-active span {
  color: rgba(255, 255, 255, 0.78);
}

.hot-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--ink-mute);
}

.hot-row button {
  padding: 5px 10px;
  border-radius: 999px;
  background: #f3f7f4;
  font-size: 12px;
  color: var(--ink-soft);
  transition:
    color 0.2s ease,
    background 0.2s ease;
}

.hot-row button:hover {
  color: var(--brand-dark);
  background: var(--brand-soft);
}

.result-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 16px 2px 12px;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.result-meta strong {
  color: var(--brand);
}

.result-meta button {
  font-size: 12px;
  font-weight: 600;
  color: var(--brand);
}

.result-meta button:hover {
  text-decoration: underline;
}

.item-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.item-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 14px;
  text-align: left;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: #fff;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.2s ease;
}

.item-card:hover {
  border-color: var(--tone);
  box-shadow: 0 12px 24px -20px var(--tone);
  transform: translateY(-2px);
}

.item-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
}

.item-card__name {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.4;
}

.item-card__chevron {
  flex: none;
  color: var(--ink-mute);
  transition:
    transform 0.2s ease,
    color 0.2s ease;
}

.item-card:hover .item-card__chevron {
  transform: translateX(2px);
  color: var(--tone);
}

.item-card__aliases {
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--ink-mute);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.search-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 44px 20px;
  text-align: center;
}

.search-empty__icon {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  margin-bottom: 14px;
  border-radius: 18px;
  color: var(--ink-soft);
  background: #eef3ef;
}

.search-empty h3 {
  font-size: 17px;
  font-weight: 700;
}

.search-empty p {
  max-width: 400px;
  margin-top: 8px;
  font-size: 13px;
  line-height: 1.75;
  color: var(--ink-soft);
}

.search-empty__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-top: 18px;
}

.more-row {
  display: flex;
  justify-content: center;
  margin-top: 16px;
}

@media (max-width: 980px) {
  .item-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .search-card {
    padding: 16px;
  }

  .item-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 420px) {
  .item-grid {
    grid-template-columns: 1fr;
  }
}
</style>
