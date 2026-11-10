// Version the key so an older Companion process cannot leave the launcher
// permanently hidden after the native app has been replaced or restarted.
export const COMPANION_ACTIVE_KEY = "paperly:companion-active:v3";
export const COMPANION_INSTALLED_KEY = "paperly:companion-installed:v1";
export const COMPANION_STATE_EVENT = "paperly:companion-state";
export const COMPANION_OPEN_EVENT = "paperly:companion-open";

export function companionIsActive(): boolean {
  if (typeof window === "undefined") return false;
  const active = window.localStorage.getItem(COMPANION_ACTIVE_KEY) === "1";
  if (!active && window.sessionStorage.getItem("paperly:companion-active:v2") === "1") {
    window.localStorage.setItem(COMPANION_ACTIVE_KEY, "1");
    return true;
  }
  return active;
}

export function setCompanionActive(active: boolean): void {
  if (typeof window === "undefined") return;
  if (active) {
    window.localStorage.setItem(COMPANION_ACTIVE_KEY, "1");
    window.localStorage.setItem(COMPANION_INSTALLED_KEY, "1");
  }
  else window.localStorage.removeItem(COMPANION_ACTIVE_KEY);
  window.dispatchEvent(new CustomEvent(COMPANION_STATE_EVENT, { detail: { active } }));
}

export function companionWasInstalled(): boolean {
  return typeof window !== "undefined" && window.localStorage.getItem(COMPANION_INSTALLED_KEY) === "1";
}

export function forgetCompanionInstallation(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(COMPANION_INSTALLED_KEY);
}

export function sendCompanionCommand(
  command: "open" | "minimize",
  readerUrl?: string,
  anchor?: { x: number; y: number },
): void {
  if (typeof document === "undefined") return;
  const launcher = document.createElement("iframe");
  launcher.hidden = true;
  if (command === "open" && readerUrl) {
    const parameters = new URLSearchParams({ url: readerUrl });
    if (anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
      parameters.set("anchorX", anchor.x.toFixed(1));
      parameters.set("anchorY", anchor.y.toFixed(1));
    }
    launcher.src = `paperly://open?${parameters.toString()}`;
  } else {
    launcher.src = "paperly://minimize";
  }
  document.body.appendChild(launcher);
  window.setTimeout(() => launcher.remove(), 1500);
}

export function requestCompanionOpen(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(COMPANION_OPEN_EVENT));
}
