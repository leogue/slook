#!/bin/sh
# Local demo only: adds fictional people to the stack of compose.dev.yaml and opens
# their access as soon as each one has created a passkey and signed in once.
#
#   sh infra/dev/people.sh                 # Alice Martin, Bruno Lefèvre, Chloé Garnier
#   sh infra/dev/people.sh "Nora Petit" "Yanis Roux"
#
# One-time codes go to ~/slook-codes.txt (readable by you only), never to the terminal.
# The approval is the one an owner makes in « Équipe », run on their behalf: never point
# this script at anything but the disposable local database.
set -eu
cd "$(dirname "$0")/../.."
[ $# -gt 0 ] || set -- "Alice Martin" "Bruno Lefèvre" "Chloé Garnier"
compose() { docker compose -f compose.dev.yaml "$@"; }
sql() { compose exec -T postgres psql -X -q -A -t -v ON_ERROR_STOP=1 -U postgres -d slook_local "$@"; }

owner=$(sql -c "SELECT o.org_id||' '||o.default_workspace_id||' '||p.account_id
    FROM slook.organization o JOIN slook.principal p ON p.org_id=o.org_id AND p.org_role='owner'
    JOIN identity.account a ON a.id=p.account_id WHERE a.last_authenticated_at IS NOT NULL
    ORDER BY o.org_id LIMIT 1")
[ -n "$owner" ] || { echo "Créez d’abord le propriétaire (init) et connectez-vous une fois." >&2; exit 1; }
set -- "$@" "--"
org=${owner%% *}; rest=${owner#* }; workspace=${rest%% *}; account=${rest#* }

codes="$HOME/slook-codes.txt"
umask 077
: > "$codes"
pending=""
while [ "$1" != "--" ]; do
    name=$1; shift
    out=$(compose run --rm --no-deps -T -e SLOOK_ORG_ID="$org" -e SLOOK_WORKSPACE_ID="$workspace" \
        -e SLOOK_MEMBER_NAME="$name" migrate cargo run -q --locked -p slook-server -- provision \
        --allow-secret-stdout 2>/dev/null)
    principal=$(printf '%s\n' "$out" | sed -n 's/^Pending principal: //p')
    code=$(printf '%s\n' "$out" | sed -n 's/^First key authorization[^:]*: //p')
    [ -n "$principal" ] && [ -n "$code" ] || { echo "Échec pour $name" >&2; exit 1; }
    given=${name%% *}; family=${name#"$given"}; family=${family# }
    sql -v pid="$principal" -v given="$given" -v family="$family" \
        -c "UPDATE slook.principal SET given_name=:'given', family_name=:'family' WHERE id=:'pid'"
    printf '%s : %s\n' "$name" "$code" >> "$codes"
    pending="$pending $principal"
    echo "Ajouté : $name"
done
echo "Codes (10 minutes, usage unique) : $codes"
echo "Pour chaque personne : un autre profil Chrome, « J’ai un code d’invitation », puis connexion."
echo "J’ouvre l’accès dès la première connexion. Ctrl+C pour arrêter."

deadline=$(( $(date +%s) + 900 ))
while [ -n "$pending" ] && [ "$(date +%s)" -lt "$deadline" ]; do
    left=""
    for principal in $pending; do
        ready=$(sql -v pid="$principal" -c "SELECT p.display_name FROM slook.principal p
            JOIN identity.account a ON a.id=p.account_id
            WHERE p.id=:'pid' AND p.state='pending' AND a.last_authenticated_at IS NOT NULL")
        if [ -n "$ready" ]; then
            sql -v o="$org" -v w="$workspace" -v owner="$account" -v pid="$principal" <<'SQL'
BEGIN;
SELECT set_config('slook.org_id', :'o', true), set_config('slook.account_id', :'owner', true);
SELECT slook.manage_member(:'o', :'w', :'pid', (SELECT account_id FROM slook.principal WHERE id = :'pid'));
COMMIT;
SQL
            echo "Accès ouvert : $ready"
        else
            left="$left $principal"
        fi
    done
    pending=$left
    [ -z "$pending" ] || sleep 2
done
[ -z "$pending" ] && echo "Tout le monde est entré." || echo "Délai dépassé : approuvez les autres depuis « Équipe »."
