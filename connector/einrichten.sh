#!/usr/bin/env bash
# Einmalige Einrichtung des Claude-Connectors „IMH Notizbuch“ im Google-Cloud-Projekt imh-notizbuch.
# In der Google Cloud Console oben rechts die Cloud Shell öffnen und ausführen:
#   curl -fsSL https://raw.githubusercontent.com/IMH-Hannover/IMH-Notizbuch/main/connector/einrichten.sh | bash
# Darf mehrfach laufen (vorhandene Teile werden übersprungen).
set -euo pipefail
P=imh-notizbuch; R=europe-west3; REPO=IMH-Hannover/IMH-Notizbuch
RUN_SA=notizbuch-connector@$P.iam.gserviceaccount.com; DEP_SA=notizbuch-deploy@$P.iam.gserviceaccount.com
gcloud config set project $P >/dev/null
NR=$(gcloud projects describe $P --format='value(projectNumber)')
URL="https://notizbuch-connector-$NR.$R.run.app"
echo "== 1/6 APIs einschalten"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com firestore.googleapis.com \
  secretmanager.googleapis.com iamcredentials.googleapis.com sts.googleapis.com drive.googleapis.com --quiet
echo "== 2/6 Firestore (Anmeldedaten des Connectors)"
gcloud firestore databases describe --database='(default)' >/dev/null 2>&1 || gcloud firestore databases create --location=$R --type=firestore-native --quiet
for c in _connector_tokens _connector_codes _connector_anfragen; do
  gcloud firestore fields ttls update loeschenAm --collection-group=$c --enable-ttl --quiet >/dev/null 2>&1 || true
done
echo "== 3/6 Dienstkonten und Rechte"
gcloud iam service-accounts describe $RUN_SA >/dev/null 2>&1 || gcloud iam service-accounts create notizbuch-connector --display-name="Claude-Connector (Laufzeit)"
gcloud iam service-accounts describe $DEP_SA >/dev/null 2>&1 || gcloud iam service-accounts create notizbuch-deploy --display-name="Claude-Connector (Veröffentlichen aus GitHub)"
add() { gcloud projects add-iam-policy-binding $P --member="serviceAccount:$1" --role="$2" --condition=None --quiet >/dev/null; }
add $RUN_SA roles/datastore.user; add $RUN_SA roles/secretmanager.secretAccessor
for r in roles/run.admin roles/cloudbuild.builds.editor roles/artifactregistry.admin roles/storage.admin roles/serviceusage.serviceUsageConsumer roles/logging.viewer; do add $DEP_SA $r; done
gcloud iam service-accounts add-iam-policy-binding $RUN_SA --member="serviceAccount:$DEP_SA" --role=roles/iam.serviceAccountUser --quiet >/dev/null
add $DEP_SA roles/run.builder   # baut selbst (--build-service-account), unabhängig vom Standardkonto von Cloud Build
gcloud iam service-accounts add-iam-policy-binding $DEP_SA --member="serviceAccount:$DEP_SA" --role=roles/iam.serviceAccountUser --quiet >/dev/null
echo "== 4/6 GitHub darf veröffentlichen (ohne Schlüssel)"
gcloud iam workload-identity-pools describe github --location=global >/dev/null 2>&1 || gcloud iam workload-identity-pools create github --location=global --display-name="GitHub"
gcloud iam workload-identity-pools providers describe github --location=global --workload-identity-pool=github >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools providers create-oidc github --location=global --workload-identity-pool=github --display-name="GitHub" \
    --issuer-uri="https://token.actions.githubusercontent.com" --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
    --attribute-condition="assertion.repository=='$REPO'"
gcloud iam service-accounts add-iam-policy-binding $DEP_SA --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NR/locations/global/workloadIdentityPools/github/attribute.repository/$REPO" --quiet >/dev/null
echo "== 5/6 Schlüssel"
secret() { gcloud secrets describe "$1" >/dev/null 2>&1 || gcloud secrets create "$1" --replication-policy=automatic --quiet >/dev/null; printf '%s' "$2" | gcloud secrets versions add "$1" --data-file=- --quiet >/dev/null; }
gcloud secrets versions access latest --secret=CONNECTOR_SCHLUESSEL >/dev/null 2>&1 || secret CONNECTOR_SCHLUESSEL "$(openssl rand -base64 32)"
if ! gcloud secrets versions access latest --secret=CONNECTOR_GOOGLE_CLIENT_SECRET >/dev/null 2>&1; then
  cat <<TXT

  Jetzt einmal den Google-Anmeldeclient anlegen (neuer Browser-Tab):
    https://console.cloud.google.com/apis/credentials/oauthclient?project=$P
    Anwendungstyp: Webanwendung · Name: Claude-Connector
    Autorisierte Weiterleitungs-URI:  $URL/oauth/google-callback
    → Erstellen. Dann Client-ID und Clientschlüssel hier einfügen.
TXT
  read -r -p "  Client-ID: " CID </dev/tty
  read -r -s -p "  Clientschlüssel (wird nicht angezeigt): " CSEC </dev/tty; echo
  secret CONNECTOR_GOOGLE_CLIENT_ID "$CID"; secret CONNECTOR_GOOGLE_CLIENT_SECRET "$CSEC"
fi
echo "== 6/6 Fertig"
[ "$NR" = "500521678983" ] || echo "ACHTUNG: Projektnummer ist $NR – in .github/workflows/connector.yml die 500521678983 ersetzen (Claude Bescheid geben)."
cat <<TXT

  Connector-Adresse für Claude:  $URL/mcp
  Veröffentlicht wird automatisch über GitHub (Aktion „Connector bereitstellen“), sobald der Connector auf main liegt.
TXT
