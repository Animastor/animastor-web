// «Не сейчас» for the sign-in window (animastor-docs AUTH_IMPLEMENTATION.md §4
// «Приглашение ко входу»; Android AuthStore.suppressAutoPrompt, 0.8.12).
// The sign-in form closed without signing in → automatic prompts (a 401 of any
// request) stay quiet until the user does something that needs an account
// (noteUserAction: generation, VBook, import, export/download, a new book, the
// account button, a mode change) or signs in. No imports: the stores that mark
// explicit actions (generateStore, fileStore) use it without an import cycle
// through authStore.
let suppressed = false;

export function isAutoPromptSuppressed(): boolean {
  return suppressed;
}

export function setAutoPromptSuppressed(v: boolean): void {
  suppressed = v;
}

/** An explicit action or a mode change: a 401 it gets may open sign-in again. */
export function noteUserAction(): void {
  suppressed = false;
}
