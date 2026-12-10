import { ConnectionState } from './connection.model';
import { plateStatus } from './connection-notice';

function state(change: Partial<ConnectionState>): ConnectionState {
  return { status: 'connected', error: null, challstr: null, trouble: null, retryAt: null, attempt: 1, attemptSince: null, ...change };
}

describe('plateStatus (bug L129: the home said Online in airplane mode)', () => {
  it('says Online only while connected', () => {
    expect(plateStatus(state({}))).toEqual({ status: 'Online', dot: 'online' });
  });

  it('says there is no internet when the console has no network', () => {
    expect(plateStatus(state({ status: 'disconnected', trouble: 'no-network' }))).toEqual({ status: 'No internet', dot: 'error' });
  });

  it('says Showdown is not answering when the network is up but Showdown is not', () => {
    expect(plateStatus(state({ status: 'disconnected', trouble: 'showdown-down' }))).toEqual({ status: 'Showdown not answering', dot: 'error' });
  });

  it('says Reconnecting while it is not known why yet', () => {
    expect(plateStatus(state({ status: 'connecting' }))).toEqual({ status: 'Reconnecting…', dot: 'pending' });
  });

  it('says Reconnecting while the name is claimed back on a new connection (bug L130)', () => {
    expect(plateStatus(state({}), true)).toEqual({ status: 'Reconnecting…', dot: 'pending' });
  });
});
