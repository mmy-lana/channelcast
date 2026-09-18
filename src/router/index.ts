import { createRouter, createWebHistory } from 'vue-router';
import ChannelChatView from '../views/ChannelChatView.vue';
import AuthView from '../views/AuthView.vue';

const routes = [
  {
    path: '/',
    name: 'home',
    component: ChannelChatView,
  },
  {
    path: '/channels/:slug',
    name: 'channel-chat',
    component: ChannelChatView,
  },
  {
    path: '/auth',
    name: 'auth',
    component: AuthView,
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
});
