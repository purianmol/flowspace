// Pure board-state helpers.
//
// Cards/lists are created via REST, but the server also broadcasts the created
// entity over Socket.io *before* the HTTP response resolves. Whichever arrives
// first wins; the other must be ignored. These helpers make that dedupe rule
// explicit and testable (same array reference = "nothing changed").

const sameId = (a, b) => String(a) === String(b);

export function addCardOnce(cards, card) {
  if (cards.some((c) => sameId(c._id, card._id))) return cards;
  return [...cards, card];
}

export function addListOnce(lists, list) {
  if (lists.some((l) => sameId(l._id, list._id))) return lists;
  return [...lists, list];
}

export function addActivityOnce(activities, activity) {
  if (activities.some((a) => sameId(a._id, activity._id))) return activities;
  return [activity, ...activities];
}

// Apply a partial edit optimistically without wiping fields the patch omits.
export function applyCardPatch(card, patch) {
  const next = { ...card };
  if (patch.title !== undefined) next.title = patch.title;
  if (patch.description !== undefined) next.description = patch.description;
  return next;
}
