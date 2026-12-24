# MultiTerm points ZDOTDIR here for the shells it starts. Hand over to the user's own files right away,
# then report the current folder at every prompt (OSC 9;9) and keep `mt` on the PATH.
if [[ -n "${MULTITERM_USER_ZDOTDIR-}" ]]; then export ZDOTDIR="$MULTITERM_USER_ZDOTDIR"; else unset ZDOTDIR; fi
[[ -r "${ZDOTDIR:-$HOME}/.zshenv" ]] && source "${ZDOTDIR:-$HOME}/.zshenv"
if [[ -o interactive ]]; then
  _multiterm_prompt() {
    [[ ":$PATH:" == *":$MULTITERM_BIN:"* ]] || export PATH="$MULTITERM_BIN:$PATH"
    printf '\e]9;9;%s\a' "$PWD"
  }
  typeset -ga precmd_functions
  precmd_functions+=(_multiterm_prompt)
fi
