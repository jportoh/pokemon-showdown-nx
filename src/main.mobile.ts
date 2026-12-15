import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { markAppBooted } from './app/core/runtime/code-source';
import { setStageSize } from './app/core/gl/stage-size';
import { mobileConfig } from './app/mobile/mobile.config';
import { phoneStage } from './app/mobile/phone-stage';

// The phone build: the same app on a portrait stage, with its own screens (app/mobile). The stage's
// size is fixed before anything draws.
setStageSize(phoneStage());
// Every gesture on the page is the canvas's: without this the browser takes a moving finger as its
// own pan or pull-to-refresh, cancels the pointer and sends only the odd move, so lists scroll in jumps.
document.documentElement.style.touchAction = 'none';
document.documentElement.style.overscrollBehavior = 'none';
document.body.style.touchAction = 'none';

bootstrapApplication(App, mobileConfig)
  .then(() => markAppBooted())
  .catch((err) => console.error(err));
