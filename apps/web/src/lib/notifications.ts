export async function requestWicketNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.requestPermission();
}

export async function showWicketNotification(payload: {
  batter: string;
  bowler: string;
  wicketType: string | null;
  score: string;
  overs: string;
}): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const title = `WICKET! ${payload.score} (${payload.overs})`;
  const body =
    payload.wicketType === 'run_out'
      ? `${payload.batter} is run out!`
      : `${payload.batter} dismissed (${payload.wicketType ?? 'out'}) by ${payload.bowler}`;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, {
          body,
          icon: '/icon.svg',
          badge: '/icon.svg',
          tag: `krikbuzz-wicket-${Date.now()}`,
        });
        return;
      }
    }
    new Notification(title, { body, icon: '/icon.svg' });
  } catch {
    // Ignore notification errors in restricted contexts
  }
}
