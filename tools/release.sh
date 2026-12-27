#!/bin/zsh
# Publishes the version set in build.sh. Usage: tools/release.sh <notes.md>
# Commit first. Copies of Orrelis pick the release up that night, so this is the step that ships it.
set -e
cd "${0:A:h}/.."
notes="${1:?Give a file with the release notes}"
version="$(sed -n 's/^version=//p' build.sh)" zip="dist/Orrelis-$(sed -n 's/^version=//p' build.sh).zip"
[ -z "$(git status --porcelain)" ] || { echo "Commit your changes first."; exit 1; }
[ "$(git branch --show-current)" = master ] || { echo "Switch to master first."; exit 1; }
export GH_TOKEN="$(gh auth token --user tylercwn)"
if gh release view "v$version" --repo tylercwn/orrelis >/dev/null 2>&1; then echo "Version $version is already out. Raise it in build.sh."; exit 1; fi
./build.sh
codesign -d -r- dist/Orrelis.app 2>&1 | grep -q "certificate leaf" || { echo "Not signed with the lasting identity, so macOS would ask everyone for access again. See tools/identity.sh."; exit 1; }
ditto -c -k --keepParent dist/Orrelis.app "$zip"
swift tools/sign.swift "$zip"
grep -qF "\"$(swift tools/sign.swift key)\"" Sources/updates.swift || { echo "The signing key does not match the one in the app."; exit 1; }
git -c credential.helper= -c credential.helper='!gh auth git-credential' push origin master
gh release create "v$version" "$zip" "$zip.sig" --repo tylercwn/orrelis --target master --title "Orrelis $version" --notes-file "$notes"
