import { Routes } from '@angular/router';
import { MobileTab } from './ui/tab-bar';

const placeholder = (tab: MobileTab) => ({
  path: tab,
  data: { tab },
  loadComponent: () => import('./placeholder/placeholder-scene').then((c) => c.PlaceholderScene),
});

/** The phone's screens: the tab bar's five, each a portrait scene. */
export const mobileRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./home/mobile-home-scene').then((c) => c.MobileHomeScene),
  },
  placeholder('play'),
  placeholder('teams'),
  placeholder('live'),
  placeholder('more'),
  { path: '**', redirectTo: '' },
];
