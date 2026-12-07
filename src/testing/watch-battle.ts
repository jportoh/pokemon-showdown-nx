import { TestBed } from '@angular/core/testing';
import { BattleMusic } from '@core/audio/battle-music';
import { RenderScheduler } from '@core/runtime/render-scheduler';
import { BattleConnection, BattlePokemon } from '@features/battle/models/battle';
import { BattleStore } from '@features/battle/state/battle-store';
import { ShowdownConnection } from '@features/connection/showdown-connection';
import { ShowdownLogin } from '@features/connection/showdown-login';
import { Subject } from 'rxjs';

/**
 * A BattleStore that has watched `log` (a battle's protocol lines, as a spectator gets them) from start
 * to end. Spectating, the battle so far is applied at once (the code a live battle and a replay run),
 * so the state read afterwards is the battle's end, with no timers or animations involved. The music,
 * the render loop and the server are stand-ins.
 */
export function watchBattle(log: string): BattleStore {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      {
        provide: BattleMusic,
        useValue: { start: () => Promise.resolve(), stop() {}, preview() {}, begin() {}, end() {} },
      },
      { provide: RenderScheduler, useValue: { request() {} } },
      { provide: ShowdownConnection, useValue: { frames: new Subject() } },
      { provide: ShowdownLogin, useValue: { userId: () => '' } },
    ],
  });
  const store = TestBed.inject(BattleStore);
  const connection: BattleConnection = {
    spectating: true,
    roomId: 'battle-test',
    start: (onMessage) => onMessage(log),
    choose() {},
    forfeit() {},
    stop() {},
  };
  store.start(connection);
  return store;
}

/** A Pokémon the battle has seen, by its identity ("p1: Garchomp"). */
export function pokemonOf(store: BattleStore, ident: string): BattlePokemon | undefined {
  const side = ident.slice(0, 2) as 'p1' | 'p2';
  return store.sides()[side].pokemon.find((p) => p.ident === ident);
}
