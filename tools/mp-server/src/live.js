// The open rooms, as moderation needs them: who is in them, and what can be done to them. The directory of open races has
// the real ones; until it is in this Worker there are none.
export const live = {
  listRooms: async env => [], closeRoom: async (env, code, why) => {}, removePlayer: async (env, code, tag, why) => {}, noticeRoom: async (env, code, n) => {},
  // the game's own list of words that no name may have in it: (name) -> true when it is fine
  nameFine: name => true,
};
