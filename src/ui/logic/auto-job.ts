// PR #47 follow-up: display state of the "auto-handle job offers" checkbox.
// Runtime (showAutoJob): while toolbar auto-choice is on, job proposals are answered automatically unless the
// player explicitly set autoJobAuto to 'off'. The checkbox shows that effective state, so an unset value looks
// checked while auto-choice is on. Display only: nothing is written to the save.
export function jobAutoShown(setting: string | undefined, autoChoiceOn: boolean): boolean {
  if (setting === 'on') return true;
  if (setting === 'off') return false;
  return autoChoiceOn;
}
