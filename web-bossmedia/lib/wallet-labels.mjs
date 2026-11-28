// Human labels for wallet ledger rows (account wallet, organizer balance).

const KIND_LABELS = {
  organizer_share: 'Photo sale share',
  grant: 'Shared with volunteer',
  grant_received: 'Volunteer balance',
  adjust: 'Adjustment',
  refund: 'Refund',
  topup: 'Top-up',
};

export const walletKindLabel = (kind) => KIND_LABELS[kind]
  || String(kind || 'Movement').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

// One line that says where the money came from or went: grants name the
// organizer or volunteer and the event, other rows keep their note.
export function walletTxLabel(t) {
  const at = t.event_name ? ` · ${t.event_name}` : '';
  if (t.kind === 'grant_received') return `From ${t.counterparty_name || 'an event organizer'}${at}`;
  if (t.kind === 'grant') return `To ${t.counterparty_name || 'a volunteer'}${at}`;
  return t.reason || walletKindLabel(t.kind);
}
