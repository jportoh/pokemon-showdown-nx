import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RenderScheduler } from '@core/runtime/render-scheduler';
import { ShowdownConnection } from '@features/connection/showdown-connection';
import { ShowdownLogin } from '@features/connection/showdown-login';
import { ChatRoomStore } from '@features/lobby/state/chat-room-store';
import { PokemonSet, Team } from '@features/teambuilder/models/team';
import { Subject } from 'rxjs';
import { TeamValidation, parsePopup } from './team-validation';

// The server validates: these check what we send it and how we read its answer.

describe('parsePopup', () => {
  it('reads a valid team', () => {
    expect(parsePopup('Your team is valid for [Gen 9 Champions] VGC 2026 Reg M-D.')).toEqual({
      status: 'valid',
      message: 'Your team is valid for [Gen 9 Champions] VGC 2026 Reg M-D.',
      problems: [],
    });
  });

  it('lists each reason, a clause’s detail joined to its line', () => {
    const popup =
      "Your team was rejected for the following reasons:||||- Incineroar can't learn Spore.||- You are limited to one of each Pokémon by Species Clause.||- (You have more than one Incineroar)||- Garchomp has 70 stat points, more than the 66 allowed.";
    expect(parsePopup(popup)).toEqual({
      status: 'invalid',
      message: 'Your team was rejected for these reasons:',
      problems: [
        "Incineroar can't learn Spore.",
        'You are limited to one of each Pokémon by Species Clause. (You have more than one Incineroar)',
        'Garchomp has 70 stat points, more than the 66 allowed.',
      ],
    });
  });

  it('shows anything else as it is', () => {
    expect(
      parsePopup('Due to high load, you are limited to 12 team validations every 3 minutes.'),
    ).toMatchObject({
      status: 'error',
      message: 'Due to high load, you are limited to 12 team validations every 3 minutes.',
    });
  });
});

describe('TeamValidation', () => {
  const garchomp: PokemonSet = {
    name: '',
    species: 'Garchomp',
    item: 'Choice Scarf',
    ability: 'Rough Skin',
    gender: 'M',
    shiny: false,
    evs: { atk: 32, spe: 32, hp: 2 },
    nature: 'Jolly',
    moves: ['Earthquake', 'Dragon Claw', 'Rock Slide', 'Protect'],
  };
  const team = (sets: PokemonSet[]): Team =>
    ({ id: 't1', name: 'Test', format: 'gen9championsvgc2026regmd', sets }) as Team;

  let frames: Subject<{ lines: string[] }>;
  let opened: Subject<void>;
  let status: ReturnType<typeof signal<string>>;
  let sent: string[];
  let disconnects: number;
  let validation: TeamValidation;

  beforeEach(() => {
    vi.useFakeTimers();
    frames = new Subject();
    opened = new Subject();
    status = signal('connected');
    sent = [];
    disconnects = 0;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ShowdownConnection,
          useValue: {
            frames,
            opened,
            state: () => ({ status: status() }),
            send: (_room: string, text: string) => sent.push(text),
            connect: () => status.set('connecting'),
            disconnect: () => disconnects++,
          },
        },
        { provide: ShowdownLogin, useValue: { state: () => ({ mode: null }) } },
        { provide: ChatRoomStore, useValue: { joinState: () => 'idle' } },
        { provide: RenderScheduler, useValue: { request() {} } },
      ],
    });
    validation = TestBed.inject(TeamValidation);
  });

  afterEach(() => vi.useRealTimers());

  it('sends the packed team, then the format to check it against', () => {
    validation.validate(team([garchomp]));
    expect(sent).toEqual([
      '/utm Garchomp||ChoiceScarf|RoughSkin|Earthquake,DragonClaw,RockSlide,Protect|Jolly|2,32,0,0,0,32|M||||',
      '/vtm gen9championsvgc2026regmd',
    ]);
    expect(validation.result()?.status).toBe('checking');
  });

  it('takes the server’s popup as the answer', () => {
    validation.validate(team([garchomp]));
    frames.next({ lines: ['|popup|Your team is valid for [Gen 9 Champions] VGC 2026 Reg M-D.'] });
    expect(validation.result()?.status).toBe('valid');
  });

  it('ignores popups nobody asked for', () => {
    frames.next({ lines: ['|popup|Your team was rejected for the following reasons:||- Nope.'] });
    expect(validation.result()).toBeNull();
  });

  it('asks nothing for an empty team', () => {
    validation.validate(team([]));
    expect(sent).toEqual([]);
    expect(validation.result()).toMatchObject({
      status: 'error',
      message: 'Add at least one Pokémon to validate the team.',
    });
  });

  it('connects first when offline, sends once open, and closes the connection it opened', () => {
    status.set('offline');
    validation.validate(team([garchomp]));
    expect(sent).toEqual([]);
    opened.next();
    expect(sent).toHaveLength(2);
    frames.next({ lines: ['|popup|Your team is valid for [Gen 9 Champions] VGC 2026 Reg M-D.'] });
    expect(disconnects).toBe(1);
  });

  it('gives up after 20 seconds without an answer', () => {
    validation.validate(team([garchomp]));
    vi.advanceTimersByTime(20_000);
    expect(validation.result()).toMatchObject({
      status: 'error',
      message: "The server didn't answer. Check the connection and try again.",
    });
  });
});
