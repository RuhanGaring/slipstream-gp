// The open rooms, as moderation needs them: who is in them, and what can be done to them (src/open.js has them). One object,
// so that a test can put made up rooms in its place. (Asked for late: the two files need one another.)
import * as open from './open.js';
import { badName } from './names.js';
export const live = {
  listRooms: env => open.listRooms(env), closeRoom: (env, code, why) => open.closeRoom(env, code, why), removePlayer: (env, code, tag, why) => open.removePlayer(env, code, tag, why), noticeRoom: (env, code, n) => open.noticeRoom(env, code, n), usage: env => open.openUsage(env),
  // the game's own list of words that no name may have in it
  nameFine: name => !badName(name),
};
