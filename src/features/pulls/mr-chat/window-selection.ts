// A window move remounts the sidebar. Its draft and current conversation must
// land together. Normal component mounts still default to the latest chat.
const selected = new Map<string, string | null>();
const incoming = new Map<string, string | null>();

export const getReviewChatSelection = (id: string) => selected.get(id);
export const getIncomingReviewChatSelection = (id: string) => incoming.get(id);
export function clearIncomingReviewChatSelection(id: string) {
  incoming.delete(id);
}

export function rememberReviewChatSelection(
  id: string,
  value: string | null | undefined,
) {
  if (value === undefined) selected.delete(id);
  else selected.set(id, value);
}

export function receiveReviewChatSelection(
  id: string,
  value: string | null | undefined,
) {
  rememberReviewChatSelection(id, value);
  if (value === undefined) incoming.delete(id);
  else incoming.set(id, value);
}
