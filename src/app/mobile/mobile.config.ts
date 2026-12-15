import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withHashLocation } from '@angular/router';
import { SpriteBitmaps } from '@core/gl/sprite-bitmaps';
import { mobileRoutes } from './mobile.routes';

/** The phone build's providers: the app's, with the phone's screens. */
export const mobileConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(mobileRoutes, withHashLocation()),
    // A phone's browser decodes images off the main thread; the console's JavaScript decoder would
    // freeze the screen for a whole sprite sheet at a time (Teams took seconds to show).
    provideAppInitializer(() => {
      inject(SpriteBitmaps).decoder = 'browser';
    }),
  ],
};
