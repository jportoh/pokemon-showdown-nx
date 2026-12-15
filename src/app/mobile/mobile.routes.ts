import { Routes } from '@angular/router';
import { MobileTab } from './ui/tab-bar';

const placeholder = (tab: MobileTab) => ({
  path: tab,
  data: { tab },
  loadComponent: () => import('./placeholder/placeholder-scene').then((c) => c.PlaceholderScene),
});

/** The phone's screens: the tab bar's five, each a portrait scene, and the ones opened from them. */
export const mobileRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./home/mobile-home-scene').then((c) => c.MobileHomeScene),
  },
  placeholder('play'),
  {
    path: 'teams',
    loadComponent: () => import('./teams/teams-scene').then((c) => c.MobileTeamsScene),
  },
  {
    // A team's Pokémon being edited (?slot= which one): opened from Teams, with a back arrow.
    path: 'teams/:id',
    loadComponent: () => import('./teams/team-editor-scene').then((c) => c.MobileTeamEditorScene),
  },
  placeholder('live'),
  placeholder('more'),
  { path: '**', redirectTo: '' },
];
