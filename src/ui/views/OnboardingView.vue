<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useCultureStore } from '../stores/useCultureStore';
import { getSeedCultures } from '../../data/seedCultures';
import type { CountryCode } from '../../domain/interfaces/types';

const { t } = useI18n();
const router = useRouter();
const settingsStore = useSettingsStore();
const cultureStore = useCultureStore();
const selectedCountry = ref<CountryCode>('UA');

const currentSlide = ref(0);
const touchStartX = ref(0);
const touchEndX = ref(0);

const slides = [
  {
    titleKey: 'onboarding.slide1Title',
    textKey: 'onboarding.slide1Text',
    icon: 'grain',
  },
  {
    titleKey: 'onboarding.slide2Title',
    textKey: 'onboarding.slide2Text',
    icon: 'elevator',
  },
  {
    titleKey: 'onboarding.slide3Title',
    textKey: 'onboarding.slide3Text',
    icon: 'history',
  },
  {
    titleKey: 'onboarding.slide4Title',
    textKey: 'onboarding.slide4Text',
    icon: 'country',
  },
];

function onTouchStart(e: TouchEvent) {
  touchStartX.value = e.changedTouches[0].screenX;
}

function onTouchEnd(e: TouchEvent) {
  touchEndX.value = e.changedTouches[0].screenX;
  handleSwipe();
}

function handleSwipe() {
  const delta = touchStartX.value - touchEndX.value;
  if (Math.abs(delta) < 40) return;
  if (delta > 0 && currentSlide.value < slides.length - 1) {
    currentSlide.value++;
  } else if (delta < 0 && currentSlide.value > 0) {
    currentSlide.value--;
  }
}

function nextSlide() {
  if (currentSlide.value < slides.length - 1) currentSlide.value++;
}

function prevSlide() {
  if (currentSlide.value > 0) currentSlide.value--;
}

function next() {
  if (currentSlide.value < slides.length - 1) {
    currentSlide.value++;
  } else {
    complete();
  }
}

async function complete() {
  try {
    localStorage.setItem('graincheck_onboarding_completed', 'true');
  } catch {
    // Private browsing or quota exceeded
  }

  // Apply selected country
  await settingsStore.load();
  await settingsStore.setCountry(selectedCountry.value);

  // Seed default cultures if store is empty
  await cultureStore.load();
  if (cultureStore.cultures.length === 0) {
    const seeds = getSeedCultures(selectedCountry.value);
    for (const s of seeds) {
      await cultureStore.add(s.name, s.price, undefined, s.baseHumidity, s.baseMixin);
    }
  }

  router.replace('/');
}
</script>

<template>
  <div
    class="onboarding"
    @touchstart="onTouchStart"
    @touchend="onTouchEnd"
    @keydown.right.prevent="nextSlide"
    @keydown.left.prevent="prevSlide"
    @keydown.enter.prevent="next"
    tabindex="0"
  >
    <div class="slides-wrapper">
      <div
        class="slides-track"
        :style="{ transform: `translateX(-${currentSlide * 100}%)` }"
      >
        <div
          v-for="(slide, index) in slides"
          :key="index"
          class="slide"
        >
          <div class="slide-icon">
            <!-- Slide 1: grain/wheat CSS icon -->
            <template v-if="slide.icon === 'grain'">
              <div class="icon-grain">
                <div class="grain-stem"></div>
                <div class="grain-left grain-kernel"></div>
                <div class="grain-right grain-kernel"></div>
                <div class="grain-left2 grain-kernel"></div>
                <div class="grain-right2 grain-kernel"></div>
                <div class="grain-left3 grain-kernel"></div>
                <div class="grain-right3 grain-kernel"></div>
                <div class="grain-top grain-kernel"></div>
              </div>
            </template>

            <!-- Slide 2: elevator/building icon -->
            <template v-else-if="slide.icon === 'elevator'">
              <div class="icon-elevator">
                <div class="elev-body">
                  <div class="elev-window"></div>
                  <div class="elev-window"></div>
                  <div class="elev-window"></div>
                  <div class="elev-window"></div>
                </div>
                <div class="elev-silo">
                  <div class="elev-silo-cap"></div>
                </div>
                <div class="elev-silo elev-silo-sm">
                  <div class="elev-silo-cap"></div>
                </div>
              </div>
            </template>

            <!-- Slide 3: history/clock icon -->
            <template v-else-if="slide.icon === 'history'">
              <div class="icon-history">
                <div class="history-circle">
                  <div class="history-hand history-hand-long"></div>
                  <div class="history-hand history-hand-short"></div>
                  <div class="history-center"></div>
                </div>
                <div class="history-lines">
                  <div class="history-line"></div>
                  <div class="history-line history-line-short"></div>
                  <div class="history-line"></div>
                </div>
              </div>
            </template>

            <!-- Slide 4: country selector -->
            <template v-else-if="slide.icon === 'country'">
              <div class="country-selector">
                <button
                  class="country-btn"
                  :class="{ 'country-btn--active': selectedCountry === 'UA' }"
                  @click.stop="selectedCountry = 'UA'"
                >
                  <span class="country-flag">🇺🇦</span>
                  <span class="country-name">Україна</span>
                </button>
                <button
                  class="country-btn"
                  :class="{ 'country-btn--active': selectedCountry === 'KZ' }"
                  @click.stop="selectedCountry = 'KZ'"
                >
                  <span class="country-flag">🇰🇿</span>
                  <span class="country-name">Қазақстан</span>
                </button>
              </div>
            </template>
          </div>

          <h1 class="slide-title">{{ t(slide.titleKey) }}</h1>
          <p class="slide-text">{{ t(slide.textKey) }}</p>
        </div>
      </div>
    </div>

    <!-- Dot indicators -->
    <div class="dots" role="tablist" :aria-label="t('onboarding.slide1Title')">
      <button
        v-for="(_, index) in slides"
        :key="index"
        class="dot"
        :class="{ 'dot--active': index === currentSlide }"
        role="tab"
        :aria-selected="index === currentSlide"
        :aria-label="`Slide ${index + 1}`"
        @click="currentSlide = index"
      ></button>
    </div>

    <!-- Action button -->
    <button class="btn-next" @click="next">
      {{ currentSlide < slides.length - 1 ? t('onboarding.next') : t('onboarding.start') }}
    </button>
  </div>
</template>

<style scoped>
.onboarding {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  background: linear-gradient(160deg, #2E7D32 0%, #1B5E20 100%);
  color: #fff;
  overflow: hidden;
  padding-bottom: env(safe-area-inset-bottom, 24px);
}

/* Slides */
.slides-wrapper {
  flex: 1;
  width: 100%;
  overflow: hidden;
  display: flex;
  align-items: center;
}

.slides-track {
  display: flex;
  width: 100%;
  transition: transform 0.38s cubic-bezier(0.4, 0, 0.2, 1);
}

.slide {
  min-width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 32px 20px;
  text-align: center;
  gap: 20px;
}

.slide-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 140px;
  height: 140px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.15);
  margin-bottom: 8px;
}

.slide-title {
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.5px;
  margin: 0;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
}

.slide-text {
  font-size: 17px;
  line-height: 1.55;
  margin: 0;
  color: rgba(255, 255, 255, 0.88);
  max-width: 300px;
}

/* Dots */
.dots {
  display: flex;
  gap: 0;
  margin-bottom: 28px;
}

.dot {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: transparent;
  border: none;
  padding: 0;
  cursor: pointer;
  position: relative;
  -webkit-tap-highlight-color: transparent;
}
.dot::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.4);
  transform: translate(-50%, -50%);
  transition: background 0.25s, transform 0.25s;
}
.dot--active::after {
  background: #fff;
  transform: translate(-50%, -50%) scale(1.3);
}

/* Button */
.btn-next {
  width: calc(100% - 48px);
  max-width: 360px;
  padding: 16px;
  border: none;
  border-radius: 14px;
  background: #fff;
  color: #1B5E20;
  font-size: 17px;
  font-weight: 700;
  cursor: pointer;
  transition: opacity 0.2s, transform 0.15s;
  margin-bottom: 20px;
  letter-spacing: 0.2px;
  -webkit-tap-highlight-color: transparent;
}

.btn-next:active {
  opacity: 0.85;
  transform: scale(0.98);
}

/* ── CSS Icons ── */

/* Grain / Wheat */
.icon-grain {
  position: relative;
  width: 64px;
  height: 72px;
}

.grain-stem {
  position: absolute;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  width: 4px;
  height: 56px;
  background: rgba(255, 255, 255, 0.9);
  border-radius: 2px;
}

.grain-kernel {
  position: absolute;
  width: 18px;
  height: 10px;
  background: rgba(255, 255, 255, 0.9);
  border-radius: 50%;
}

.grain-left  { left: 8px;  top: 36px; transform: rotate(-35deg); }
.grain-right { right: 8px; top: 36px; transform: rotate(35deg); }
.grain-left2  { left: 5px;  top: 22px; transform: rotate(-30deg); }
.grain-right2 { right: 5px; top: 22px; transform: rotate(30deg); }
.grain-left3  { left: 8px;  top: 10px; transform: rotate(-20deg); }
.grain-right3 { right: 8px; top: 10px; transform: rotate(20deg); }
.grain-top { left: 50%; top: 2px; transform: translateX(-50%) rotate(0deg); }

/* Elevator / Building */
.icon-elevator {
  position: relative;
  width: 72px;
  height: 72px;
  display: flex;
  align-items: flex-end;
  gap: 4px;
}

.elev-body {
  width: 44px;
  height: 56px;
  background: rgba(255, 255, 255, 0.85);
  border-radius: 4px 4px 0 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px;
  padding: 8px 6px 4px;
  align-content: start;
}

.elev-window {
  background: #2E7D32;
  border-radius: 2px;
  height: 10px;
}

.elev-silo {
  width: 16px;
  height: 48px;
  background: rgba(255, 255, 255, 0.7);
  border-radius: 2px 2px 0 0;
  position: relative;
  align-self: flex-end;
}

.elev-silo-cap {
  position: absolute;
  top: -6px;
  left: 50%;
  transform: translateX(-50%);
  width: 0;
  height: 0;
  border-left: 9px solid transparent;
  border-right: 9px solid transparent;
  border-bottom: 6px solid rgba(255, 255, 255, 0.7);
}

.elev-silo-sm {
  width: 12px;
  height: 38px;
}
.elev-silo-sm .elev-silo-cap {
  border-left-width: 7px;
  border-right-width: 7px;
  border-bottom-color: rgba(255, 255, 255, 0.7);
}

/* History / Clock */
.icon-history {
  display: flex;
  align-items: center;
  gap: 12px;
}

.history-circle {
  position: relative;
  width: 52px;
  height: 52px;
  border: 4px solid rgba(255, 255, 255, 0.9);
  border-radius: 50%;
  flex-shrink: 0;
}

.history-hand {
  position: absolute;
  bottom: 50%;
  left: 50%;
  transform-origin: bottom center;
  background: rgba(255, 255, 255, 0.9);
  border-radius: 2px;
}

.history-hand-long {
  width: 3px;
  height: 17px;
  transform: translateX(-50%) rotate(-40deg);
}

.history-hand-short {
  width: 3px;
  height: 11px;
  transform: translateX(-50%) rotate(70deg);
}

.history-center {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #fff;
  transform: translate(-50%, -50%);
}

.history-lines {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.history-line {
  width: 28px;
  height: 4px;
  background: rgba(255, 255, 255, 0.85);
  border-radius: 2px;
}

.history-line-short {
  width: 18px;
}

/* Country selector */
.country-selector {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-width: 220px;
}
.country-btn {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 20px;
  border-radius: 14px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.8);
  font-size: 17px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
  -webkit-tap-highlight-color: transparent;
}
.country-btn--active {
  border-color: #fff;
  background: rgba(255, 255, 255, 0.25);
  color: #fff;
  transform: scale(1.03);
}
.country-flag {
  font-size: 28px;
  line-height: 1;
}
.country-name {
  flex: 1;
}
</style>
