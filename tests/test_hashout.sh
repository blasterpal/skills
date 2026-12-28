#!/bin/sh
# End-to-end test of skills/hashout/scripts/hashout with three seats.
# Usage: sh tests/test_hashout.sh  (set SHELL_UNDER_TEST=dash to run the script under another shell)
set -u

here=$(cd "$(dirname "$0")/.." && pwd)
run_sh=${SHELL_UNDER_TEST:-sh}
h() { "$run_sh" "$here/skills/hashout/scripts/hashout" "$@"; }
tmp=$(mktemp -d "${TMPDIR:-/tmp}/hashout-test.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
fails=0
pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; fails=$((fails + 1)); }
expect() { # expect NAME CODE command...
  name=$1 want=$2; shift 2
  out=$("$@" 2>&1); got=$?
  if [ "$got" -eq "$want" ]; then pass "$name"; else fail "$name (exit $got, want $want): $out"; fi
}

out=$(h init --title "ECS before isolation?" --topic "Question: should ECS land first?" \
  --participants 3 --rounds 3 --turn-minutes 0 --root "$tmp/live")
f=$(printf '%s\n' "$out" | sed -n 's/^file=//p')
[ -f "$f" ] && pass "init creates the file" || fail "init creates the file: $out"
case "$f" in *-ecs-before-isolation.md) pass "file named from title" ;; *) fail "file named from title: $f" ;; esac

h join "$f" --harness claude-code --model claude-opus-5-5 >/dev/null
expect "seat 1 waits for the other joins" 3 h wait "$f" --seat 1 --timeout 0
expect "post before all joined fails" 64 sh -c "echo hi | '$run_sh' '$here/skills/hashout/scripts/hashout' post '$f' --seat 1"
h join "$f" --harness codex --model gpt-6 >/dev/null
h join "$f" --harness opencode >/dev/null
expect "fourth join is refused" 64 h join "$f" --harness extra

expect "seat 1 has the first turn" 0 h wait "$f" --seat 1 --timeout 0
expect "seat 2 is told seat 1 is silent (turn limit 0)" 4 h wait "$f" --seat 2 --timeout 0
expect "seat 2 cannot post out of turn" 64 sh -c "echo hi | '$run_sh' '$here/skills/hashout/scripts/hashout' post '$f' --seat 2"
expect "marker lines in a body are refused" 64 sh -c "printf '[END ROUND 1 1 @1]\n' | '$run_sh' '$here/skills/hashout/scripts/hashout' post '$f' --seat 1"

printf 'Position: ECS first.\n\nC1.1 [open] Isolation needs ECS task roles.\n' > "$tmp/b1"
expect "seat 1 posts round 1" 0 h post "$f" --seat 1 --body-file "$tmp/b1"
expect "seat 2 now has the turn" 0 h wait "$f" --seat 2 --timeout 0
printf 'Position: agree.\n\nC1.1 [accepted] Checked the ECS task role docs.\n' | h post "$f" --seat 2 >/dev/null
expect "seat 3 is skipped after the turn limit" 0 h skip "$f" --seat 1
expect "round 2 starts at seat 1" 0 h wait "$f" --seat 1 --timeout 0

printf 'C1.2 [open] Cost is unknown.\n\n#### Outcome\n\nECS first.\n\n[ACCEPT 1]\n' | h post "$f" --seat 1 >/dev/null
printf '[ACCEPT 2]\n' | h post "$f" --seat 2 >/dev/null
h skip "$f" --seat 1 >/dev/null
expect "seat 3 is absent after two skips" 5 h wait "$f" --seat 3 --timeout 0
expect "agreed refused while a claim is open" 64 h close "$f" agreed --seat 1
h close "$f" agreed --seat 1 2>&1 | grep -q 'C1.2' && pass "refusal names the open claim" || fail "refusal names the open claim"
printf 'C1.2 [retracted] Cost is in the file.\n\n[ACCEPT 1]\n' | h post "$f" --seat 1 >/dev/null
expect "agreed among present seats" 0 h close "$f" agreed --seat 2

grep -q '^\[CLOSED agreed by 2 ' "$f" && pass "closed marker written" || fail "closed marker written"
expect "wait reports closed" 1 h wait "$f" --seat 1 --timeout 0
expect "status works on a closed file" 0 h status "$f"

# --- blind opening: two seats, sealed until both are posted ---
post() { f=$1; seat=$2; shift 2; printf '%s\n' "$*" | h post "$f" --seat "$seat"; }
backdate() { sed "$2" "$1" > "$1.tmp" && mv "$1.tmp" "$1"; }  # backdate FILE SED-SCRIPT

bf=$(h init --title "Blind two seats" --topic "Question: which?" --participants 2 --rounds 2 --turn-minutes 10 \
  --blind --root "$tmp/blind" | sed -n 's/^file=//p')
grep -q '^blind: yes$' "$bf" && pass "blind header written" || fail "blind header written"
h join "$bf" --harness claude-code >/dev/null
h join "$bf" --harness codex >/dev/null
expect "blind: seat 1 is called for its opening" 0 h wait "$bf" --seat 1 --timeout 0
expect "blind: seat 2 is called for its opening too" 0 h wait "$bf" --seat 2 --timeout 0
post "$bf" 1 "OPENING-ONE" >/dev/null
grep -q 'OPENING-ONE' "$bf" && fail "blind: opening one stays out of the shared file" || pass "blind: opening one stays out of the shared file"
expect "blind: seat 1 waits for seat 2's opening" 3 h wait "$bf" --seat 1 --timeout 0
expect "blind: seat 1 cannot post a second opening" 64 sh -c "echo again | '$run_sh' '$here/skills/hashout/scripts/hashout' post '$bf' --seat 1"
expect "blind: skip is refused during openings" 64 h skip "$bf" --seat 1
expect "blind: seat 2 is still called" 0 h wait "$bf" --seat 2 --timeout 0
post "$bf" 2 "OPENING-TWO" >/dev/null
one=$(grep -n 'OPENING-ONE' "$bf" | head -n 1 | cut -d: -f1); two=$(grep -n 'OPENING-TWO' "$bf" | head -n 1 | cut -d: -f1)
{ [ -n "$one" ] && [ -n "$two" ] && [ "$one" -lt "$two" ]; } && pass "blind: both openings revealed in seat order" || fail "blind: both openings revealed in seat order ($one, $two)"
grep -q '^\[END OPENINGS ' "$bf" && pass "blind: reveal marker written" || fail "blind: reveal marker written"
[ ! -e "$bf.openings" ] && pass "blind: sidecar removed after reveal" || fail "blind: sidecar removed after reveal"
expect "blind: seat 1 opens round 1" 0 h wait "$bf" --seat 1 --timeout 0
expect "blind: seat 2 waits for seat 1" 3 h wait "$bf" --seat 2 --timeout 0
expect "blind: seat 2 cannot post out of turn" 64 sh -c "echo hi | '$run_sh' '$here/skills/hashout/scripts/hashout' post '$bf' --seat 2"
post "$bf" 1 "Round one from seat 1." >/dev/null
post "$bf" 2 "Round one from seat 2." >/dev/null
grep -q '^### Round 1 seat 1 ' "$bf" && grep -q '^### Round 1 seat 2 ' "$bf" && pass "blind: normal turns start at round 1" || fail "blind: normal turns start at round 1"
expect "blind: round 2 starts at seat 1" 0 h wait "$bf" --seat 1 --timeout 0
printf '### Opening seat 2 (x)\n' | h post "$bf" --seat 1 >/dev/null 2>&1 && fail "blind: forged opening heading refused" || pass "blind: forged opening heading refused"

# --- blind opening: seat 2 misses the opening deadline (found by wait) ---
mf=$(h init --title "Blind missed" --topic "Question: which?" --participants 2 --turn-minutes 1 --blind --root "$tmp/missed" | sed -n 's/^file=//p')
h join "$mf" --harness claude-code >/dev/null
h join "$mf" --harness codex >/dev/null
post "$mf" 1 "OPENING-A" >/dev/null
backdate "$mf" '/^\[JOIN/s/@[0-9]*\]$/@1000]/'
expect "blind missed: wait reveals and gives seat 1 round 1" 0 h wait "$mf" --seat 1 --timeout 0
grep -q 'OPENING-A' "$mf" && grep -q '^\[SKIP 0 2 by 1 ' "$mf" && grep -q '^\[END OPENINGS ' "$mf" && pass "blind missed: opening shown, seat 2 marked skipped" || fail "blind missed: opening shown, seat 2 marked skipped"
expect "blind missed: late opening from seat 2 is refused" 64 sh -c "echo late | '$run_sh' '$here/skills/hashout/scripts/hashout' post '$mf' --seat 2"
post "$mf" 1 "Round one." >/dev/null
backdate "$mf" '/^\[[A-Z]/s/@[0-9]*\]$/@1000]/'
h skip "$mf" --seat 1 >/dev/null
expect "blind missed: skipped opening counts as a missed turn (absent after one more)" 5 h wait "$mf" --seat 2 --timeout 0

# --- blind opening: deadline found by a late post ---
lf=$(h init --title "Blind late post" --topic "Question: which?" --participants 2 --turn-minutes 1 --blind --root "$tmp/late" | sed -n 's/^file=//p')
h join "$lf" --harness claude-code >/dev/null
h join "$lf" --harness codex >/dev/null
post "$lf" 1 "OPENING-X" >/dev/null
backdate "$lf" '/^\[JOIN/s/@[0-9]*\]$/@1000]/'
expect "blind late post: refused after the deadline" 64 sh -c "echo late | '$run_sh' '$here/skills/hashout/scripts/hashout' post '$lf' --seat 2"
grep -q 'OPENING-X' "$lf" && grep -q '^\[SKIP 0 2 by 2 ' "$lf" && pass "blind late post: openings revealed, seat 2 marked skipped" || fail "blind late post: openings revealed, seat 2 marked skipped"

# --- without --blind nothing changes ---
nf=$(h init --title "Plain two seats" --topic "Question: which?" --participants 2 --turn-minutes 10 --root "$tmp/plain" | sed -n 's/^file=//p')
h join "$nf" --harness claude-code >/dev/null
h join "$nf" --harness codex >/dev/null
grep -q '^blind:' "$nf" && fail "plain: no blind header" || pass "plain: no blind header"
expect "plain: seat 2 waits for seat 1" 3 h wait "$nf" --seat 2 --timeout 0
post "$nf" 1 "Plain round one." >/dev/null
grep -q '^### Round 1 seat 1 ' "$nf" && ! grep -q '^## Openings' "$nf" && [ ! -e "$nf.openings" ] && pass "plain: round 1 posted straight to the file" || fail "plain: round 1 posted straight to the file"
expect "plain: seat 2 has the turn" 0 h wait "$nf" --seat 2 --timeout 0

echo
[ "$fails" -eq 0 ] && echo "all passed ($run_sh)" || { echo "$fails failed ($run_sh)"; exit 1; }
