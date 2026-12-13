export interface Row {
  term: string;
  text: string;
}

export interface Layer {
  source: string;
  rule: string;
}

export interface Merge {
  title: string;
  defaults: string;
  override: string;
  result: string;
}

export const LAYERS: readonly Layer[] = [
  { source: "--set, --set-string, --set-json, --set-file, --set-literal", rule: "The last one wins." },
  { source: "-f, --values files", rule: "The last file wins." },
  { source: "Parent chart's values.yaml, under the subchart's name", rule: "Subcharts only." },
  { source: "The chart's values.yaml", rule: "Defaults." },
];

export const GLOBALS =
  "global: is copied into every subchart, and the parent's copy wins. A subchart can't read other parent values.";

export const MERGES: readonly Merge[] = [
  {
    title: "Maps merge key by key",
    defaults: "limits:\n  cpu: 500m\n  memory: 256Mi",
    override: "limits:\n  memory: 512Mi",
    result: "limits:\n  cpu: 500m\n  memory: 512Mi",
  },
  {
    title: "Lists are replaced whole",
    defaults: "args:\n  - --verbose\n  - --port=8080",
    override: "args:\n  - --port=9090",
    result: "args:\n  - --port=9090",
  },
  {
    title: "null deletes a default key",
    defaults: "probe:\n  httpGet:\n    path: /ready\n  timeout: 5",
    override: "probe:\n  httpGet: null\n  tcpSocket:\n    port: 8080",
    result: "probe:\n  tcpSocket:\n    port: 8080\n  timeout: 5",
  },
];

export const SET_FORMS: readonly Row[] = [
  { term: "a.b=x,c=y", text: "Nested key; commas separate pairs." },
  { term: "list={a,b}", text: "A list." },
  { term: "list[0].port=80", text: "One list item by index." },
  { term: 'labels."app\\.io/tier"=web', text: "A dot inside a key, escaped." },
  { term: "--set-string tag=1.10", text: "Keeps the value a string." },
  { term: "--set-json 'ports=[80,443]'", text: "A JSON value." },
  { term: "--set-file conf=app.conf", text: "The file's contents." },
  { term: "--set-literal", text: "The value as written, commas and backslashes included." },
];

export const REUSE: readonly Row[] = [
  { term: "--reuse-values", text: "The last release's values plus the new overrides." },
  { term: "--reset-values", text: "The chart's defaults plus the new overrides." },
  { term: "--reset-then-reuse-values", text: "Defaults, then the last release's values, then the overrides, so new defaults appear." },
];

export const TEMPLATE = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "app.fullname" . }}
  labels:
    {{- include "app.labels" . | nindent 4 }}
spec:
  replicas: {{ .Values.replicas }}
  selector:
    matchLabels:
      {{- include "app.selectorLabels" . | nindent 6 }}
  template:
    metadata:
      labels:
        {{- include "app.selectorLabels" . | nindent 8 }}
      annotations:
        checksum/config: {{ include (print $.Template.BasePath "/configmap.yaml") . | sha256sum }}
    spec:
      containers:
        - name: app
          image: "{{ .Values.image.repository }}:{{ required "set image.tag" .Values.image.tag }}"
          {{- with .Values.resources }}
          resources:
            {{- toYaml . | nindent 12 }}
          {{- end }}
`;

export const FUNCTIONS: readonly Row[] = [
  { term: "include | nindent", text: "Renders a named template as a string that can be piped. {{- trims the line break before it; nindent adds one and indents." },
  { term: "toYaml", text: "A map or list as YAML at column 0; nindent indents it." },
  { term: "required", text: "Stops rendering with the message when the value is empty." },
  { term: "default", text: "0, false, \"\", [] and {} count as empty, so false can't override a true default." },
  { term: "quote", text: "For strings YAML would read as a number or a boolean." },
  { term: "with, range", text: "Rebind the dot; $ still reaches the root." },
  { term: "lookup", text: "Reads the live cluster. Always empty under helm template." },
  { term: "checksum/config", text: "Changes when the ConfigMap changes, so the pods roll." },
];

export const COMMANDS: readonly Row[] = [
  { term: "helm upgrade --install <release> <chart>", text: "Installs when the release doesn't exist, upgrades otherwise. Every run is a new revision." },
  { term: "--rollback-on-failure", text: "Rolls back to the last successful revision when the upgrade fails. Turns on --wait=watcher." },
  { term: "helm template <release> <chart>", text: "Renders locally without a cluster. CRDs only with --include-crds, API versions from --api-versions." },
  { term: "--dry-run=server", text: "Renders and validates against the cluster without changing it." },
  { term: "helm diff upgrade <release> <chart>", text: "Shows what an upgrade would change. Needs the helm-diff plugin." },
  { term: "helm history <release>", text: "Stored revisions, 10 by default (--history-max)." },
  { term: "helm rollback <release> [revision]", text: "Redeploys an earlier revision as a new one; without a number, the previous." },
  { term: "helm get values <release> --all", text: "The computed values; without --all, only the supplied ones." },
  { term: "helm uninstall <release>", text: "Deletes the resources and the history. --keep-history keeps the record; helm.sh/resource-policy: keep keeps a resource." },
  { term: "helm dependency update", text: "Fetches the dependencies in Chart.yaml into charts/ and writes Chart.lock." },
];

export const LAYOUT: readonly Row[] = [
  { term: "Chart.yaml", text: "apiVersion v2, name, version (SemVer), appVersion, type, dependencies." },
  { term: "values.schema.json", text: "JSON Schema checked against the final values by install, upgrade, lint and template." },
  { term: "crds/", text: "Plain YAML. Created on first install only, never upgraded or deleted." },
  { term: "templates/", text: "Files starting with _ render nothing and hold named templates." },
  { term: "templates/NOTES.txt", text: "Printed after install and upgrade." },
  { term: "type: library", text: "Named templates only; not installable, used as a dependency." },
];

export const OCI: readonly Row[] = [
  { term: "helm push app-1.2.0.tgz oci://<registry>/charts", text: "The repository comes from the chart's name, the tag from its version." },
  { term: "helm install <release> oci://<registry>/charts/app --version 1.2.0", text: "Or @sha256:<digest> instead of --version; a chart with another digest is refused." },
  { term: 'repository: "oci://<registry>/charts"', text: "A dependency in Chart.yaml, without the chart's name." },
  { term: "helm registry login <host>", text: "The host only, with no scheme or path." },
];

export const HELM4: readonly string[] = [
  "--atomic is now --rollback-on-failure and --force is --force-replace. The old names still work with a warning.",
  "New releases use server-side apply. Existing releases keep the method they were created with; --server-side overrides it.",
  "--wait takes a strategy: watcher (kstatus), hookOnly or legacy. --wait alone means watcher, no flag means hookOnly.",
  "Post-renderers are plugins; a path to an executable is no longer accepted.",
  "Charts with apiVersion v2 work unchanged. Chart API v3 is experimental.",
];
