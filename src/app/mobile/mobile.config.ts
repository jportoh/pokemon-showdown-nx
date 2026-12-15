import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withHashLocation } from '@angular/router';
import { mobileRoutes } from './mobile.routes';

/** The phone build's providers: the app's, with the phone's screens. */
export const mobileConfig: ApplicationConfig = {
  providers: [provideBrowserGlobalErrorListeners(), provideRouter(mobileRoutes, withHashLocation())],
};
