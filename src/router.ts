import { createRouter, createWebHashHistory } from 'vue-router';
import MainLayout from './ui/layouts/MainLayout.vue';

const ONBOARDING_KEY = 'graincheck_onboarding_completed';

const routes = [
  {
    path: '/onboarding',
    name: 'onboarding',
    component: () => import('./ui/views/OnboardingView.vue'),
  },
  {
    path: '/',
    component: MainLayout,
    children: [
      {
        path: '',
        name: 'calculator',
        component: () => import('./ui/views/CalculatorView.vue'),
      },
      {
        path: 'prices',
        name: 'prices',
        component: () => import('./ui/views/PricesView.vue'),
      },
      {
        path: 'elevators',
        name: 'elevators',
        component: () => import('./ui/views/ElevatorsView.vue'),
      },
      {
        path: 'elevators/new',
        name: 'elevator-new',
        component: () => import('./ui/views/ElevatorFormView.vue'),
      },
      {
        path: 'elevators/:id',
        name: 'elevator-edit',
        component: () => import('./ui/views/ElevatorFormView.vue'),
      },
      {
        path: 'cultures',
        name: 'cultures',
        component: () => import('./ui/views/CulturesView.vue'),
      },
      {
        path: 'ledger',
        name: 'ledger',
        component: () => import('./ui/views/LedgerView.vue'),
      },
      {
        path: 'history',
        name: 'history',
        component: () => import('./ui/views/HistoryView.vue'),
      },
      {
        path: 'settings',
        name: 'settings',
        component: () => import('./ui/views/SettingsView.vue'),
      },
      {
        path: 'subscribe',
        name: 'subscribe',
        component: () => import('./ui/views/SubscribeView.vue'),
      },
    ],
  },
];

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
});

router.beforeEach((to) => {
  let completed = false;
  try {
    completed = !!localStorage.getItem(ONBOARDING_KEY);
  } catch {
    // localStorage unavailable (Capacitor native, private browsing) — skip onboarding guard
    completed = true;
  }
  if (!completed && to.name !== 'onboarding') {
    return { name: 'onboarding' };
  }
});
