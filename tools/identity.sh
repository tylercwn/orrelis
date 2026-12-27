#!/bin/zsh
# Signs the app the same way every time, so macOS keeps the access you gave it after an update.
# Usage: tools/identity.sh new          makes the identity, once
#        tools/identity.sh sign <app>   signs with it, or without a name when there is none (macOS then asks again after each build)
# It lives in its own keychain in ~/.config/orrelis/signing. Your login keychain and its list are never touched.
set -e
place="$HOME/.config/orrelis/signing" chain="$HOME/.config/orrelis/signing/orrelis.keychain-db"
own() { HOME="$place/home" CFFIXED_USER_HOME="$place/home" "$@"; }
case "$1" in
  new)
    [ ! -e "$place" ] || { echo "There is already an identity in $place. Replacing it would make macOS ask everyone again."; exit 1; }
    umask 077; mkdir -p "$place/home/Library/Preferences" "$place/home/Library/Keychains"; work="$(mktemp -d)"
    openssl=/usr/bin/openssl
    uuidgen > "$place/pass"
    print -l '[req]' 'distinguished_name=d' 'x509_extensions=e' 'prompt=no' '[d]' 'CN=Orrelis Signing' '[e]' 'basicConstraints=critical,CA:false' 'keyUsage=critical,digitalSignature' 'extendedKeyUsage=critical,codeSigning' > "$work/settings"
    $openssl req -x509 -newkey rsa:2048 -nodes -days 7300 -config "$work/settings" -keyout "$work/private" -out "$work/public" 2>/dev/null
    $openssl pkcs12 -export -inkey "$work/private" -in "$work/public" -name "Orrelis Signing" -out "$work/both" -passout "file:$place/pass"
    own security create-keychain -p "$(<$place/pass)" "$chain"
    own security import "$work/both" -k "$chain" -f pkcs12 -P "$(<$place/pass)" -T /usr/bin/codesign >/dev/null
    own security set-key-partition-list -S apple-tool:,apple: -s -k "$(<$place/pass)" "$chain" >/dev/null
    own security list-keychains -d user -s "$chain"
    $openssl x509 -in "$work/public" -noout -fingerprint -sha1 | sed 's/.*=//;s/://g' > "$place/fingerprint"
    rm "$work"/{settings,private,public,both}; rmdir "$work"
    echo "Made the signing identity in $place. Keep a private copy of that folder.";;
  sign)
    if [ -e "$place/fingerprint" ]; then
      own security unlock-keychain -p "$(<$place/pass)" "$chain"
      own codesign --force --keychain "$chain" -s "$(<$place/fingerprint)" "$2" 2>/dev/null
    else codesign --force --sign - "$2" 2>/dev/null; fi;;
  *) sed -n '2,5p' "$0"; exit 1;;
esac
