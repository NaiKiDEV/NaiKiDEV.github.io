import type { Tool } from "../kit/types.ts";
import {
  CMD_AUTOSCALING,
  CMD_DEFAULTS,
  CMD_PRODUCTION,
  CMD_PRODUCTION_TEMPLATE,
  CMD_SET,
  CMD_STAGING,
  CMD_STAGING_TAG,
  DEPLOYMENT,
  DEPLOYMENT_INDENT,
  PAST_BEFORE_UPGRADE,
  ROLLBACK,
  VALUES,
  VALUES_WITHOUT_AUTOSCALING,
  preset,
  type HelmPreset,
} from "./project.ts";

export const tool: Tool<HelmPreset> = {
  slug: "helm",
  title: "Helm charts",
  summary: "How Helm merges values from several sources, renders a chart's templates into Kubernetes manifests, and keeps the history of a release.",
  topics: ["delivery"],
  order: 2,
  intro: [
    "Helm installs applications on Kubernetes from charts. A chart is a directory of templates for Kubernetes manifests, a values.yaml file with default settings and a Chart.yaml file with the chart's name and version. Installing a chart creates a release: a named instance of the chart in a namespace, with a history of revisions.",
    "Every install and upgrade does two things before it touches the cluster. It merges values from several sources into one tree, which decides the setting each template sees, and it renders the templates as text, which is valid YAML only if each value lands at the right indentation.",
    "The example deploys the Node.js web service from the [Docker page](/tools/docker/) to a staging and a production environment.",
  ],
  instrument: {
    label: "Values files, templates and rendered output",
    files: [
      { id: "values.yaml", label: "values.yaml" },
      { id: "values-staging.yaml", label: "values-staging.yaml" },
      { id: "values-production.yaml", label: "values-production.yaml" },
      { id: "deployment.yaml", label: "deployment.yaml" },
      { id: "_helpers.tpl", label: "_helpers.tpl" },
    ],
  },
  sections: [
    {
      id: "releases",
      title: "Charts, releases and values",
      body: [
        "A chart keeps its templates under templates/, its defaults in values.yaml and its metadata in Chart.yaml. The values supplied at install or upgrade time are merged over the defaults, and templates read the result as [[tpl:.Values|.Values]], next to built-in objects such as the [[tpl:.Release|release]] and the [[tpl:.Chart|chart]].",
        "A release is a chart installed under a name in a namespace, and upgrade, rollback and uninstall act on the release rather than on the chart. Installing the same chart twice under different names, for example once per environment or once per tenant, gives two releases with separate values and separate histories.",
      ],
      preset: preset(CMD_STAGING, "manifest", "values.yaml", { play: "write" }),
    },
    {
      id: "precedence",
      title: "Where values come from",
      body: [
        "Helm builds the values from these sources, each overriding the ones before it: the chart's values.yaml; for a subchart, which is a chart installed as a dependency of another, the values its parent chart sets for it; each file passed with `-f` or `--values`, in the order given; and the values passed with `--set` and its variants. When one command line sets the same key twice with the same flag, the later one wins.",
        "A setting that changes with every deployment, such as the [[value:image.tag|image tag]], usually comes from the command line of the pipeline that built the image, and settings that differ per environment come from a file per environment. `helm get values` prints the values a release was given, and with `--all` it prints the merged result.",
      ],
      preset: preset(CMD_STAGING_TAG, "values", "values-staging.yaml", { before: { command: CMD_STAGING } }),
    },
    {
      id: "merging",
      title: "Maps merge, lists are replaced",
      body: [
        "Values form a tree of maps, lists and scalars. When two sources set the same key and both values are maps, Helm merges them key by key, so a file that changes one key under [[value:resources|resources]] keeps the chart's other keys there. Any other value replaces the one below it whole, and that includes lists: a file that sets [[value:env|a list of environment variables]] drops every item of the chart's list, and has to repeat the items it wants to keep.",
        "Setting a key to null removes it, together with the chart's default for it. An environment file uses this to drop a setting the chart defines, such as a [[value:resources.limits.cpu|CPU limit]]. An empty string or a zero is still a value, and a template that passes the map to toYaml renders it.",
      ],
      preset: preset(CMD_STAGING, "values", "values-staging.yaml", { before: { command: CMD_DEFAULTS } }),
    },
    {
      id: "set",
      title: "Values on the command line",
      body: [
        "`--set` takes comma-separated `key=value` pairs. Dots separate levels of the tree, a number in square brackets addresses a list item, braces build a list, and a backslash escapes a dot or comma that belongs to a key or value. Helm infers types: true and false become booleans, null removes the key, whole numbers that don't start with a zero become integers, and anything else is a string. `--set-string` keeps every value a string, `--set-json` takes JSON, `--set-file` reads the value from a file and `--set-literal` takes the rest of the argument as it is, commas included.",
        "Helm applies these flags in a fixed order by kind, `--set-json`, `--set`, `--set-string`, `--set-file` and then `--set-literal`, whatever their order on the command line. An index applies to the list built so far from the `-f` files and earlier flags, and the chart's defaults are merged in last. An [[value:env|index into a list]] that only the chart's values.yaml defines therefore builds a new list holding only that item, with null entries before it, and the new list replaces the chart's.",
      ],
      preset: preset(CMD_SET, "values", "values.yaml", { before: { command: CMD_DEFAULTS } }),
    },
    {
      id: "environments",
      title: "Values per environment",
      body: [
        "A common layout keeps one values file per environment, next to the chart or in a separate deployment repository, and deploys with the chart, the environment's file and the image tag. Each file holds only what differs from the chart's defaults, such as [[value:replicaCount|replica counts]], [[value:resources|resource sizes]] and the [[value:database.host|hosts of backing services]]. `helm upgrade --install` installs the release when it doesn't exist yet and upgrades it otherwise, so the same command serves the first deployment and every later one.",
        "Every upgrade has to pass the environment's file again. An upgrade computes its values from the chart's defaults and the flags on that command line, and reuses the previous revision's values only with `--reuse-values` or when it gets no values at all. A values file in Git is readable by everyone with access to the repository, so secrets reach the cluster another way: the chart refers to a Kubernetes Secret by name, and a separate tool creates the Secret from a secret store.",
      ],
      preset: preset(CMD_PRODUCTION, "values", "values-production.yaml", { before: { command: CMD_STAGING_TAG } }),
    },
    {
      id: "templates",
      title: "Templates and built-in objects",
      body: [
        "Every file under templates/ is a Go template. It renders to text, and Helm reads the text as one or more Kubernetes manifests separated by `---` lines. Besides .Values, templates see the release's name, namespace and revision and whether this is an install or an upgrade as [[tpl:.Release|.Release]], the contents of Chart.yaml as [[tpl:.Chart|.Chart]], and the cluster's Kubernetes version and API versions as .Capabilities.",
        "Actions sit between double braces. [[tpl:if|if]] renders a block when its value isn't empty; [[tpl:with|with]] does the same and makes the value the current object inside the block; range repeats a block for each item of a list or map. A pipe passes the result of one function to the next as its last argument. A dash inside the opening or closing braces removes the whitespace and line break on that side of the action, which keeps actions on their own lines from leaving blank lines in the output. The functions come from Go's text/template, the Sprig library, and a few that Helm adds, such as include, required, toYaml and tpl.",
      ],
      preset: preset(CMD_AUTOSCALING, "manifest", "deployment.yaml", { before: { command: CMD_PRODUCTION_TEMPLATE } }),
    },
    {
      id: "helpers",
      title: "Named templates and _helpers.tpl",
      body: [
        "define declares a named template, and [[tpl:include|include]] renders one with a given object and returns the text, so the result can be piped on, for example into nindent. A chart's [[tpl:api.labels|labels]] and [[tpl:api.fullname|full name]] are usually defined once this way and included in every manifest, so every object of the release carries the same labels and selectors.",
        "Files whose names start with an underscore are not rendered as manifests, and by convention a chart's named templates live in templates/_helpers.tpl. Template names are global across a chart and all its subcharts, and when two charts define the same name the one loaded last wins, so each name starts with the name of the chart that defines it. The older template action also renders a named template, but its output can't be piped, which is why charts use include.",
      ],
      preset: preset(CMD_PRODUCTION, "manifest", "_helpers.tpl", { play: "helpers" }),
    },
    {
      id: "indentation",
      title: "toYaml and nindent",
      body: [
        "Templates produce text, and Kubernetes reads that text as YAML, where indentation is structure. toYaml turns a value into YAML text that starts at column zero. nindent starts a new line and indents every line by the given number of spaces; indent does the same without the new line. The usual form puts the action on its own line with a dash, `{{- toYaml .Values.resources | nindent 12 }}`: the dash removes the line break and the spaces before the action, and nindent puts them back on every line.",
        "With [[tpl:{{ toYaml .Values.resources|indent]] on a line that is already indented, the first line gets the line's own spaces plus indent's, the following lines get only indent's, and the YAML parser rejects the manifest. Other mistakes still parse. toYaml without nindent leaves its first line at the template's indentation and starts the others at column zero, and a count that is too small moves keys under a different parent; only the API server can reject those.",
      ],
      preset: preset(CMD_STAGING, "indent", "deployment.yaml", { changes: { "deployment.yaml": DEPLOYMENT_INDENT }, before: { changes: { "deployment.yaml": DEPLOYMENT } } }),
    },
    {
      id: "required",
      title: "default and required",
      body: [
        "default returns the fallback it's given when the value piped into it is empty, which is how a chart falls back to the [[tpl:default .Chart.AppVersion|chart's appVersion]] when no image tag is set. Empty means missing, false, zero, an empty string or an empty list or map, so `default true .Values.enabled` can never be false; a setting that defaults to true needs a check for whether the key exists, such as hasKey.",
        "[[tpl:required|required]] stops rendering with the given message when the value is missing or an empty string. It suits settings that have no sensible default, such as the host of a database, and the error names the template and position of the call before anything reaches the cluster.",
      ],
      preset: preset(CMD_DEFAULTS, "manifest", "deployment.yaml", { before: { command: CMD_STAGING } }),
    },
    {
      id: "missing",
      title: "Missing keys and nil pointers",
      body: [
        "A key missing from the values renders as an empty string, which can produce YAML that parses but means something else. Reading a key below a missing map fails instead: [[tpl:.Values.autoscaling.enabled|a test of autoscaling.enabled]] without an autoscaling map stops with a nil pointer error, because the template asks for a field of a value that doesn't exist. The same happens when an environment file sets a map to null, and when a template reads a nested key the chart's values.yaml doesn't define.",
        "Two guards keep the template working without the map: [[tpl:with|with]] renders its block only when the value is set, and `(.Values.autoscaling | default dict).enabled` reads from an empty map when the real one is missing. Defining every key a template reads in the chart's values.yaml, even as an empty map, avoids the error and documents the setting.",
      ],
      preset: preset(CMD_STAGING, "manifest", "deployment.yaml", { changes: { "values.yaml": VALUES_WITHOUT_AUTOSCALING }, before: { changes: { "values.yaml": VALUES } } }),
    },
    {
      id: "diff",
      title: "Rendering and diffing before an upgrade",
      body: [
        "`helm template` renders a chart locally without contacting a cluster, so it runs in CI and in code review. It can't see the cluster: lookup returns nothing and .Capabilities holds defaults instead of the cluster's version and APIs. `helm install` and `helm upgrade` with `--dry-run=server` render against the real cluster and have the API server validate the result without changing anything.",
        "The helm-diff plugin shows what an upgrade would change. `helm diff upgrade` renders the new revision and compares it with the manifest stored for the current one, and with `--three-way-merge` it compares with the live objects, so changes made outside Helm show up too.",
      ],
      snippet: {
        lang: "sh",
        code: `helm template api ./api -n shop -f values-production.yaml --set image.tag=1.4.3
helm diff upgrade api ./api -n shop -f values-production.yaml --set image.tag=1.4.3`,
      },
      preset: preset(CMD_PRODUCTION, "revisions", "values-production.yaml", { past: PAST_BEFORE_UPGRADE }),
    },
    {
      id: "history",
      title: "Release history and rollback",
      body: [
        "Each revision is stored in the release's namespace, by default as a Secret named sh.helm.release.v1.<release>.v<revision> and labelled owner=helm. It holds the chart, the values supplied for that revision, the rendered manifest and the status, as gzipped JSON. `helm history` lists the revisions, `helm get values` and `helm get manifest` read one back, and `--history-max` limits how many an upgrade keeps, 10 by default.",
        "`helm rollback` creates a new revision with the chart, values and manifest of an earlier one and applies it. It changes only the objects in the release: data the application wrote, schema migrations and objects outside the chart stay as they are. `--rollback-on-failure`, the Helm 4 name for `--atomic`, rolls an upgrade back when it fails and waits for resources to become ready. Helm 4 applies new releases with server-side apply, where the API server merges the change and records which tool owns each field, and releases created by Helm 3 keep client-side apply until an upgrade passes `--server-side`.",
      ],
      snippet: {
        lang: "sh",
        code: `helm history api -n shop
helm get values api -n shop --revision 4
helm rollback api 4 -n shop`,
      },
      preset: ROLLBACK,
    },
    {
      id: "dependencies",
      title: "Dependencies, subcharts and umbrella charts",
      body: [
        "A chart lists the charts it needs under dependencies in Chart.yaml, each with a name, a version range and a repository. `helm dependency update` downloads them into charts/ and records the exact versions in Chart.lock. Each dependency becomes a subchart, rendered with its own templates and values and installed as part of the parent's release.",
        "The parent sets a subchart's values under a key with the subchart's name or alias, and those override the subchart's defaults. A subchart can't read its parent's values; values under global are the exception, visible to the parent and every subchart as .Values.global. A condition such as postgresql.enabled turns a dependency on or off from values.",
        "An umbrella chart has few or no templates of its own and lists several services as dependencies, so they install as one release. They then share one history: an upgrade of any of them is an upgrade of the release, and a rollback rolls all of them back.",
      ],
      snippet: {
        lang: "yaml",
        code: `apiVersion: v2
name: api
version: 0.4.0
appVersion: "1.4.2"
dependencies:
  - name: postgresql
    version: "~16.4.0"
    repository: oci://registry.example.com/charts
    condition: postgresql.enabled`,
      },
      preset: ROLLBACK,
    },
    {
      id: "versions",
      title: "Chart versions, app versions and OCI registries",
      body: [
        "Chart.yaml carries two versions. version is the chart's own SemVer version: it names the package and tags it in a registry, and a repository identifies a package by name and version, so any change to the chart needs a new one. appVersion is the version of the application the chart deploys by default; Helm treats it as information only, and charts commonly use it as the default image tag. A template fix gets a new chart version with the same appVersion.",
        "Charts are stored in OCI registries, the same registries that hold container images. `helm package` builds the archive, `helm push` uploads it with the chart's version as the tag, and install, upgrade and dependency entries refer to it with an oci:// address. A plus sign in a version becomes an underscore in the tag, because OCI tags can't contain a plus. Helm 4 can also install a chart by digest, which pins the exact package the way an image digest pins an image.",
      ],
      snippet: {
        lang: "sh",
        code: `helm package ./api
helm push api-0.4.0.tgz oci://registry.example.com/charts
helm upgrade --install api oci://registry.example.com/charts/api \\
  --version 0.4.0 -n shop -f values-production.yaml`,
      },
      preset: preset(CMD_PRODUCTION_TEMPLATE, "manifest", "_helpers.tpl", { play: "chart" }),
    },
    {
      id: "shared",
      title: "One chart for many teams",
      body: [
        "Shared chart code takes one of two forms. A library chart, with type: library in Chart.yaml, contains only named templates and can't be installed; each service keeps a small chart that depends on the library and includes its templates for a deployment, a service and other common objects. A base chart is one application chart that every service installs with its own values, so a service's repository holds only values files.",
        "Both are versioned, and the cost is in updating them. A fix in a library chart reaches a service only when the service raises its dependency version and redeploys: a pinned version gives each team control over timing and leaves old versions in production until someone bumps them, while a version range picks up the change at the next dependency update. A base chart's values are its interface, so renaming or moving a key breaks every values file that sets it; such changes need a new major version, and a values.schema.json file lets Helm reject values that don't match the schema before rendering.",
      ],
      preset: preset(CMD_PRODUCTION, "values", "values-production.yaml"),
    },
  ],
  related: [{ label: "Helm cheat sheet", href: "/sheets/helm/" }],
};
