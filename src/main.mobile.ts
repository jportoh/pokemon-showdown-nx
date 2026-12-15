import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { markAppBooted } from './app/core/runtime/code-source';
import { setStageSize } from './app/core/gl/stage-size';
import { mobileConfig } from './app/mobile/mobile.config';
import { phoneStage } from './app/mobile/phone-stage';

// The phone build: the same app on a portrait stage, with its own screens (app/mobile). The stage's
// size is fixed before anything draws.
setStageSize(phoneStage());

bootstrapApplication(App, mobileConfig)
  .then(() => markAppBooted())
  .catch((err) => console.error(err));
