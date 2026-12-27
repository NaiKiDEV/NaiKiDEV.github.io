import type { Preset } from "../kit/types.ts";

export const VIEWS = ["values", "manifest", "indent", "revisions"] as const;
export type View = (typeof VIEWS)[number];

export type FileId = "values.yaml" | "values-staging.yaml" | "values-production.yaml" | "deployment.yaml" | "_helpers.tpl";
export type Files = Readonly<Record<FileId, string>>;

export interface Past {
  readonly command: string;
  readonly changes?: Partial<Files>;
}

export interface HelmPreset extends Preset {
  readonly files: Files;
  readonly command: string;
  readonly view: View;
  readonly tab: FileId;
  readonly before?: { readonly command?: string; readonly changes?: Partial<Files> };
  readonly play?: "write" | "helpers" | "chart";
  readonly past?: readonly Past[];
  readonly ran?: boolean;
}

export const VALUES = `replicaCount: 1

image:
  repository: registry.example.com/team/api
  tag: ""
  pullPolicy: IfNotPresent

database:
  host: ""

env:
  - name: PORT
    value: "3000"
  - name: LOG_LEVEL
    value: info

resources:
  requests:
    cpu: 100m
    memory: 128Mi
  limits:
    cpu: 500m
    memory: 256Mi

autoscaling:
  enabled: false

podAnnotations: {}
`;

export const VALUES_WITHOUT_AUTOSCALING = VALUES.replace("autoscaling:\n  enabled: false\n\n", "");

export const STAGING = `database:
  host: postgres.staging.internal

env:
  - name: LOG_LEVEL
    value: debug

resources:
  limits:
    cpu: null
`;

export const PRODUCTION = `replicaCount: 3

database:
  host: postgres.production.internal

resources:
  requests:
    cpu: 250m
    memory: 256Mi
  limits:
    cpu: null
    memory: 512Mi

podAnnotations:
  prometheus.io/scrape: "true"
`;

export const DEPLOYMENT = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "api.fullname" . }}
  labels:
    {{- include "api.labels" . | nindent 4 }}
spec:
  {{- if not .Values.autoscaling.enabled }}
  replicas: {{ .Values.replicaCount }}
  {{- end }}
  selector:
    matchLabels:
      {{- include "api.selectorLabels" . | nindent 6 }}
  template:
    metadata:
      labels:
        {{- include "api.selectorLabels" . | nindent 8 }}
      {{- with .Values.podAnnotations }}
      annotations:
        {{- toYaml . | nindent 8 }}
      {{- end }}
    spec:
      containers:
        - name: api
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
          imagePullPolicy: {{ .Values.image.pullPolicy }}
          ports:
            - containerPort: 3000
          env:
            - name: DATABASE_HOST
              value: {{ required "database.host is required" .Values.database.host | quote }}
            {{- with .Values.env }}
            {{- toYaml . | nindent 12 }}
            {{- end }}
          resources:
            {{- toYaml .Values.resources | nindent 12 }}
`;

export const DEPLOYMENT_INDENT = DEPLOYMENT.replace("            {{- toYaml .Values.resources | nindent 12 }}", "            {{ toYaml .Values.resources | indent 12 }}");

export const HELPERS = `{{- define "api.fullname" -}}
{{- if contains .Chart.Name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name .Chart.Name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}

{{- define "api.selectorLabels" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "api.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{ include "api.selectorLabels" . }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}
`;

export const CMD_STAGING = "helm template api ./api -n shop -f values-staging.yaml";
export const CMD_STAGING_TAG = "helm template api ./api -n shop -f values-staging.yaml --set image.tag=1.4.3";
export const CMD_SET = "helm template api ./api -n shop --set database.host=postgres.dev.internal --set 'env[1].value=debug'";
export const CMD_PRODUCTION = "helm upgrade --install api ./api -n shop -f values-production.yaml --set image.tag=1.4.3";
export const CMD_DEFAULTS = "helm template api ./api -n shop";
export const CMD_AUTOSCALING = "helm template api ./api -n shop -f values-production.yaml --set autoscaling.enabled=true";
export const CMD_PRODUCTION_TEMPLATE = "helm template api ./api -n shop -f values-production.yaml";
export const CMD_ROLLBACK = "helm rollback api 4 -n shop";

const SMALL_PRODUCTION = PRODUCTION.replace("replicaCount: 3", "replicaCount: 2").replace("memory: 512Mi", "memory: 384Mi");

function upgrade(tag: string, flags = ""): string {
  return `helm upgrade api ./api -n shop -f values-production.yaml --set image.tag=${tag}${flags}`;
}

export const PAST: readonly Past[] = [{ command: "helm install api ./api -n shop -f values-production.yaml" }];

export const PAST_BEFORE_UPGRADE: readonly Past[] = [
  { command: upgrade("1.4.0", " --install"), changes: { "values-production.yaml": SMALL_PRODUCTION } },
  { command: upgrade("1.4.1"), changes: { "values-production.yaml": SMALL_PRODUCTION } },
  { command: upgrade("1.4.2") },
];

export const PAST_BEFORE_ROLLBACK: readonly Past[] = [
  ...PAST_BEFORE_UPGRADE,
  { command: upgrade("1.4.3") },
  { command: upgrade("1.5.0", " --wait") },
];

export const FILES: Files = {
  "values.yaml": VALUES,
  "values-staging.yaml": STAGING,
  "values-production.yaml": PRODUCTION,
  "deployment.yaml": DEPLOYMENT,
  "_helpers.tpl": HELPERS,
};

type Extras = Pick<HelmPreset, "before" | "play" | "past" | "ran"> & { readonly changes?: Partial<Files> };

export function preset(command: string, view: View, tab: FileId, { changes, ...rest }: Extras = {}): HelmPreset {
  return { files: { ...FILES, ...changes }, command, view, tab, ...rest };
}

export const ROLLBACK = preset(CMD_ROLLBACK, "revisions", "values-production.yaml", { past: PAST_BEFORE_ROLLBACK, ran: true });
