#!/usr/bin/env bash
# scan.sh <repo-dir> : report AI-tell hits in user-facing files. Exit 1 if any HIGH hit.
set -u
R=${1:-.}; cd "$R" || exit 2
EXC=(--exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist --exclude-dir=.output --exclude-dir=.lovable
     --exclude-dir=docs --exclude-dir=__tests__ --exclude-dir=test --exclude-dir=tests --exclude-dir=.migration-backup
     --exclude=*.test.* --exclude=*lock* --exclude=CHANGELOG* --exclude=*.generated.* --exclude=FIXLOG* --exclude=AGENTS.md --exclude=CLAUDE.md --exclude=replit.md)
INC=(--include=*.tsx --include=*.ts --include=*.jsx --include=*.html --include=*.md --include=*.json --include=*.mdx)
hit(){ # level label regex [exclude-regex]
  local out; out=$(grep -rIniE "${INC[@]}" "${EXC[@]}" "$3" . 2>/dev/null | grep -vE '^\S+:[0-9]+:\s*(//|\*|/\*|#|\{/\*)' )
  [ -n "${4:-}" ] && out=$(printf '%s\n' "$out" | grep -viE "$4")
  local n; n=$(printf '%s' "$out" | grep -c . )
  printf '%-5s %-28s %4s\n' "$1" "$2" "$n"; [ "$n" -gt 0 ] && printf '%s\n' "$out" | head -${TOP:-3} | cut -c1-160 | sed 's/^/        /'
  [ "$1" = HIGH ] && [ "$n" -gt 0 ] && FAIL=1; return 0; }
FAIL=0
hit HIGH "chatbot artifact"   '(\bas an ai\b( language model)?|i hope this helps|regenerate response|knowledge cutoff|certainly! here)'
hit HIGH "placeholder copy"   '(lorem ipsum|placeholder text|your (company|brand) here|\[insert )'
hit MED  "unfinished promise" '(coming soon|\bTBD\b|under construction)' 'status:|STATUSES|"comingSoon"|test'
hit MED  "LLM style words"    '\b(delv(e|es|ing)|underscor(es|ing) the|showcas(e|es|ing)|tapestry|testament to|realm of|pivotal|intricate|seamless(ly)?|game.?changer|unlock(ing)? the|harness(ing)? the power|navigat(e|ing) the (complex|landscape))' 'emPOWER|elevated'
hit LOW  "filler phrasing"    "(it.s (important|worth) (to note|noting)|in today.s (fast|digital|ever)|ever.evolving|at the end of the day|let.s dive)"
hit LOW  "em dash in copy"    '—' '"—"|>—<|\x27—\x27|\?\? "—"|\{/\*'
hit LOW  "AI-default UI"      '((from|via|to)-(purple|violet|fuchsia)-[0-9]{3})'
exit $FAIL
