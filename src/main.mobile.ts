import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { markAppBooted } from './app/core/runtime/code-source';
import { setStageSize } from './app/core/gl/stage-size';
import { mobileConfig } from './app/mobile/mobile.config';
import { phoneStage } from './app/mobile/phone-stage';
import { routeSpritesThroughDevProxy } from './app/mobile/sprite-proxy';

// The phone build: the same app on a portrait stage, with its own screens (app/mobile). The stage's
// size is fixed before anything draws.
setStageSize(phoneStage());
// Every gesture on the page is the canvas's: without this the browser takes a moving finger as its
// own pan or pull-to-refresh, cancels the pointer and sends only the odd move, so lists scroll in jumps.
document.documentElement.style.touchAction = 'none';
document.documentElement.style.overscrollBehavior = 'none';
document.body.style.touchAction = 'none';
routeSpritesThroughDevProxy();

// The canvas draws its text with the page's font: Nunito must be in before the first word is drawn
// (a few seconds at most; past that it starts with the fallback).
const fonts = Promise.all([document.fonts.load('16px Nunito'), document.fonts.load('bold 16px Nunito')]);
const fontsOrTimeout = Promise.race([fonts, new Promise((resolve) => setTimeout(resolve, 3000))]).catch(() => undefined);

void fontsOrTimeout.then(() =>
  bootstrapApplication(App, mobileConfig)
    .then(() => markAppBooted())
    .catch((err) => console.error(err)),
);

// Installable as an app (manifest.webmanifest, sw.js). A service worker needs a secure origin: on
// plain http (the dev server on the network) it's left out and the page runs as a page.
if (isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('No service worker:', err));
}
