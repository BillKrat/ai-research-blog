#!/bin/zsh -f
set -eu
setopt pipefail
umask 077
cd "${0:A:h}/../.."
case ${1:-} in
    ''|--smoke) exec "${0:A:h}/MacReview.command" "$@" ;;
esac
folder="$HOME/Library/Application Support/Evolution/LocalReview"
report="$folder/Collaboration.txt"
if [[ ${1:-} == --prepare ]]; then
    # Only run in the developer-selected session. Never save its identifier.
    : "${CODEX_THREAD_ID:?Prepare from the selected Codex session}"
    dll=${2:?Supply the built LocalReview.dll path}
    source=client/ai-blog-research-ui/projects/collaboration/src/lib/components/conversation/collaboration-chat.ts
    revision=$(git rev-parse HEAD)
    question='How does this client distinguish a draft from a saved comment?'
    mkdir -p "$folder"
    tmp=$(mktemp "$folder/review.XXXXXXXX")
    trap 'rm -f "$tmp"' EXIT
    {
        printf 'Collaboration Chat · Local review\n%s · %s\n%s\n\n%s\n\n' "$(date)" "$revision" "$source" "$question"
        { print -r -- "$question Answer in plain language under 150 words. Cite the relevant methods and use only the supplied source."
          git show "$revision:$source"
        } | dotnet "$dll" codex
    } > "$tmp"
    mv -f "$tmp" "$report"
    exit 0
fi

if [[ ${1:-} == --report && -s "$report" ]]; then
    # Historical snapshot. Its header identifies the reviewed commit.
    exec open -a TextEdit "$report"
fi
if [[ ! -s "$report" ]] || ! grep -Fq "$(git rev-parse --verify HEAD || echo INVALID)" "$report"; then
    echo 'No review prepared for this revision. Ask Codex to refresh the local review.'
    exit 1
fi
case ${1:-} in
    --check) cat "$report" ;;
    *) exit 2 ;;
esac
