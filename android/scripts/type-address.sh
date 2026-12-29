# Sourced by the contacts, notifications and launch tests, which have `screen`, `fail` and `package`.
#
# Types an address into the connect screen's focused field and reads it back:
# a slow emulator drops a typed letter or types it twice ("htttp://…").
type_address() {
  local shown=
  for _ in 1 2 3 4; do
    adb shell input text "$1"
    for _ in 1 2 3 4 5; do
      shown="$(screen | grep -o "<node [^>]*resource-id=\"$package:id/server_input\"" | grep -o ' text="[^"]*"' | head -n 1 | cut -d '"' -f 2 || true)"
      [[ "$shown" == "$1" ]] && return 0
      sleep 1
    done
    echo "  the address field shows \"$shown\"; typing it again" >&2
    clear_address
  done
  fail "the address field shows \"$shown\" instead of $1"
}

clear_address() {
  adb shell 'input keyevent KEYCODE_MOVE_END; n=0; while [ "$n" -lt 40 ]; do input keyevent KEYCODE_DEL; n=$((n+1)); done'
}
