import type { Tool } from "../kit/types";
import { PRESETS, type TerraformPreset } from "./project.ts";

export const tool: Tool<TerraformPreset> = {
  slug: "terraform",
  title: "Terraform state and plans",
  summary: "How Terraform compares configuration, state and real infrastructure to plan a change, and how teams split, lock and promote that state.",
  topics: ["delivery"],
  order: 3,
  intro: [
    "Terraform manages infrastructure from a configuration written in HCL. Each resource block describes one object, such as a database or a storage bucket, and a provider plugin creates and changes that object through the cloud's API. Terraform records the objects it manages in a state file, which maps each block to the ID of a real object and keeps the attributes the object had after the last run.",
    "Every run compares three things: the configuration, the state and the real infrastructure. A plan reads the real objects, compares them with the configuration and lists the actions that would make them match. An apply carries out those actions in dependency order and writes the result to state.",
    "The example is the AWS infrastructure of a small Node.js web service: a Postgres database with its security group and parameter group, a bucket for uploads and a log group.",
  ],
  instrument: {
    label: "Configuration, state, infrastructure and plan",
    files: [{ id: "main.tf", label: "main.tf" }],
    panels: [
      { id: "state", label: "State" },
      { id: "infra", label: "Infrastructure" },
    ],
  },
  sections: [
    {
      id: "three-things",
      title: "Configuration, state and real infrastructure",
      body: [
        "The configuration is the set of .tf files in one directory, called the root module, and it describes what should exist. The real infrastructure is what exists in the cloud account, and it also changes without Terraform, when someone edits a setting in the console or deletes an object. The state sits between them. For each resource address, the block's type and name joined by a dot, it holds the ID of the object Terraform created or adopted and the attributes that object had after the last apply.",
        "The state is how Terraform knows which object belongs to which block, so it can tell an update from a create, and how it finds objects whose block was deleted and that should be destroyed. Two configurations that shared one state would each plan to destroy the objects only the other declares, so each state belongs to exactly one configuration.",
      ],
      preset: PRESETS.base,
    },
    {
      id: "refresh",
      title: "Refresh and drift",
      body: [
        "Before it compares anything, a plan refreshes. The provider reads every object recorded in state, and the plan works from what it finds instead of what was recorded. A difference between the two is drift, a change made outside Terraform. The plan lists drift under its own heading and then plans the actions that take the objects back to the configuration, so an apply undoes a [[res:aws_db_instance.api|manual change]] unless the configuration was updated to match.",
        "A manual change can be kept in three ways. Copying it into the configuration makes the two agree. Listing the attribute in [[line:ignore_changes|ignore_changes]] makes plans stop proposing updates to it, which suits attributes another system manages, such as tags set by a cost tool. A refresh-only plan and apply writes the real values to state and changes nothing in the account. When an object no longer exists, refresh drops it from the state the plan works from, and if its block is still there, the plan creates it again.",
        "Refreshing reads every object, which takes a while for a large state. Terraform 1.17 added a minimal refresh mode that reads only the objects the plan would change, and turning refresh off skips the reads entirely at the cost of missing drift.",
      ],
      snippet: {
        lang: "sh",
        code: `terraform plan -refresh-only
terraform apply -refresh-only
terraform plan -minimal-refresh`,
      },
      preset: PRESETS.drift,
      focus: ["res:aws_db_instance.api"],
    },
    {
      id: "actions",
      title: "Create, update in place and destroy",
      body: [
        "For each resource address, the plan compares the configuration with the refreshed state. A block with no object in state plans a [[action:create|create]], marked +. A block whose arguments differ from the recorded attributes plans an [[action:update|update in place]], marked ~, when the provider can change those arguments on the existing object. An object in state whose block is gone plans a [[action:delete|destroy]], marked -.",
        "Attributes the cloud assigns when it creates an object, such as an ID, an ARN or a database address, show as (known after apply) in the plan. An argument or output that refers to one of them is unknown during the plan as well, so a new object makes everything that uses its attributes show (known after apply) in the same places.",
      ],
      preset: PRESETS.changes,
      focus: ["res:aws_db_instance.api", "res:aws_s3_bucket.exports"],
    },
    {
      id: "replace",
      title: "Replacement",
      body: [
        "Some arguments can't be changed on an existing object because the cloud API offers no way to change them, such as a security group's name and description, a bucket's name or a parameter group's family. The provider marks them as forcing a new resource, and the registry documentation for each resource type lists them. A plan that changes one of them replaces the object, marked -/+, and flags the argument with # forces replacement.",
        "A replacement destroys the old object and creates a new one, so the object gets a new ID and everything that refers to it changes as well. When the [[res:aws_security_group.db|security group]] is replaced, the [[res:aws_db_instance.api|database]] that lists it is updated to the new group's ID, which stays (known after apply) until the group exists. For an object that holds data, such as a database or a bucket, the destroy also deletes the data. The plan summary counts a replacement once in add and once in destroy.",
      ],
      preset: PRESETS.replace,
      focus: ["res:aws_security_group.db", "res:aws_db_instance.api"],
    },
    {
      id: "order",
      title: "Dependencies and the order of an apply",
      body: [
        "Terraform builds a dependency graph from the configuration. A reference to another block's attribute is an implicit dependency, and a depends_on argument adds an explicit one where no attribute connects the two, such as a permission that has to exist before a service can start. Creates and updates run after the objects they depend on, destroys run in the reverse order, and actions that don't depend on each other run in parallel, ten at a time by default.",
        "A replacement normally destroys first. That fails when the old object is still in use, as a parameter group attached to a running database is, and even when it succeeds the object is missing until the new one is ready. With [[line:create_before_destroy|create_before_destroy]], the apply creates the new object, updates its dependents to point at it, and destroys the old one, called the deposed object, last; the plan marks this +/-. Both objects exist for a while, so a name that must be unique has to differ, which is why the [[res:aws_db_parameter_group.api|parameter group]] uses a name prefix. Terraform records the setting in state and applies it to everything that resource depends on as well.",
      ],
      preset: PRESETS.order,
      focus: ["res:aws_db_parameter_group.api", "res:aws_db_instance.api"],
    },
    {
      id: "data-sources",
      title: "Data sources",
      body: [
        "A data block reads something this configuration doesn't manage, such as a [[res:data.aws_vpc.main|network]] created by another team, or computes a value inside the provider, such as an IAM policy document. Terraform reads data sources during the plan and other blocks use the result like any attribute, so a lookup that finds nothing stops the plan before anything changes.",
        "When an argument of a data block is unknown during the plan, the read moves to the apply and the plan shows it as <=, read during apply. Everything that uses the result is unknown too: a [[res:data.aws_iam_policy_document.exports|policy document]] built from a new bucket's ARN can't be computed until the bucket exists, so the [[res:aws_iam_policy.exports|policy]] that uses it shows (known after apply). A depends_on argument on a data block also moves its read to the apply whenever the dependency has changes pending.",
      ],
      preset: PRESETS.data,
      focus: ["res:aws_s3_bucket.exports", "res:data.aws_iam_policy_document.exports", "res:aws_iam_policy.exports"],
    },
    {
      id: "prevent-destroy",
      title: "Protecting objects with prevent_destroy",
      body: [
        "With [[line:prevent_destroy|prevent_destroy]] set, any plan that would destroy the object fails, including a replacement caused by an argument that forces one. It suits objects that hold data, such as buckets and databases, where a change to a forcing argument, such as a new bucket name, would otherwise delete the data with the object.",
        "The rule lives in the resource block and isn't recorded in state, so deleting the block removes the protection with it and the next plan destroys the object. Lifecycle arguments take literal values only, because Terraform reads them while it builds the graph, before expressions are evaluated. Deletion protection in the cloud itself, such as the deletion protection setting on an RDS database, also holds against changes made outside Terraform.",
      ],
      preset: PRESETS.prevent,
      focus: ["res:aws_s3_bucket.uploads"],
    },
    {
      id: "moved",
      title: "Renaming with moved blocks",
      body: [
        "State is keyed by resource address, so renaming a block or moving it into a module looks like one object removed and another added, and the plan destroys the existing object and creates a new one. A [[block:moved|moved block]] records the old and the new address, and the plan moves the object in state instead, with nothing to destroy.",
        "Old moved blocks stay in the configuration, because any state still at the old address needs them, such as an environment that hasn't been applied since the rename or another configuration that uses the module. The state mv command makes the same rename directly in the state file, without a plan to review, which suits a one-off repair better than a change that goes through code review.",
      ],
      snippet: {
        lang: "sh",
        code: "terraform state mv aws_cloudwatch_log_group.api aws_cloudwatch_log_group.service",
      },
      preset: PRESETS.moved,
      focus: ["block:moved", "res:aws_cloudwatch_log_group.service"],
    },
    {
      id: "import-removed",
      title: "Import and removed blocks",
      body: [
        "An [[block:import|import block]] adopts an object that already exists, such as a bucket created by hand, at a resource address. The plan shows it as imported, together with any update needed to make the object match its block, and the apply writes it to state. Planning with the generate-config-out option writes a first version of the block. The import block can stay afterwards, since importing to an address that is already in state does nothing.",
        "A [[block:removed|removed block]] takes an address out of state. With destroy = false in its lifecycle, the object stays in the account and Terraform stops managing it, which is how an object passes to another configuration. Both blocks go through plan and review. The import and state rm commands change the state directly without a plan.",
      ],
      snippet: {
        lang: "sh",
        code: `terraform plan -generate-config-out=generated.tf
terraform import aws_s3_bucket.assets api-assets-prod
terraform state rm aws_cloudwatch_log_group.api`,
      },
      preset: PRESETS.import,
      focus: ["block:import", "block:removed", "res:aws_s3_bucket.assets", "res:aws_cloudwatch_log_group.api"],
    },
    {
      id: "versions",
      title: "Provider and module versions",
      body: [
        "A provider is a plugin that turns resource blocks into API calls, and its version decides which arguments exist and which of them force replacement. A required_providers block sets a version constraint, and terraform init installs the newest version that satisfies it and records the exact version and its checksums in .terraform.lock.hcl. With that file committed, every machine and CI job installs the same build, and running init with the upgrade option moves to a newer version within the constraint and rewrites the file.",
        "A module is a directory of .tf files called from a module block. A registry module takes a version constraint, a Git source pins a tag or commit in its address, and a local path shares the version of the code that calls it. The lock file covers providers only, so a module constraint that allows a range resolves to the newest matching version whenever modules are installed fresh, such as on a new CI runner, and a configuration that needs the same module version everywhere pins it exactly.",
      ],
      snippet: {
        lang: "hcl",
        code: `terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

module "service" {
  source  = "app.terraform.io/example-org/service/aws"
  version = "2.4.1"
}`,
      },
      preset: PRESETS.base,
    },
    {
      id: "remote-state",
      title: "Remote state and locking",
      body: [
        "Without a backend, the state is a terraform.tfstate file in the working directory, which works for one person on one machine. A backend stores it in a shared place, such as an S3 bucket, an Azure storage container, a Google Cloud Storage bucket or HCP Terraform, so runs from CI and from laptops read and write the same state.",
        "Two applies at the same time would start from the same state, and the second write would replace the first. A backend that supports locking takes a lock before any operation that can write state, so a second run fails with a lock error or waits as long as its lock timeout allows. The S3 backend locks with a lock file next to the state when use_lockfile is set; locking through a DynamoDB table is deprecated. Bucket versioning keeps earlier copies of the state for recovery, and the force-unlock command releases a lock left behind by a run that was killed.",
      ],
      snippet: {
        lang: "hcl",
        code: `terraform {
  backend "s3" {
    bucket       = "example-terraform-state"
    key          = "services/api/terraform.tfstate"
    region       = "eu-central-1"
    use_lockfile = true
  }
}`,
      },
      preset: PRESETS.lock,
      focus: ["res:aws_s3_bucket.exports"],
    },
    {
      id: "splitting",
      title: "Splitting state",
      body: [
        "One state for a whole system makes every plan refresh every object, needs credentials that can change everything, and lets one lock hold up every team. Platforms split state along ownership and rate of change, for example the network owned by a platform team, shared databases, and one configuration per service. Each part has its own backend key, its own credentials and its own plans.",
        "A configuration publishes values for others as root module outputs, and another configuration can read them with the terraform_remote_state data source. Reading outputs that way needs read access to the whole state file, secrets included. A data source that looks the object up in the cloud, as the [[res:data.aws_vpc.main|network lookup]] does by tag, or a value published to a parameter store keeps the reader out of the other team's state and lets the two configurations change independently.",
      ],
      snippet: {
        lang: "hcl",
        code: `data "terraform_remote_state" "network" {
  backend = "s3"
  config = {
    bucket = "example-terraform-state"
    key    = "platform/network/terraform.tfstate"
    region = "eu-central-1"
  }
}

locals {
  vpc_id = data.terraform_remote_state.network.outputs.vpc_id
}`,
      },
      preset: PRESETS.split,
      focus: ["res:data.aws_vpc.main"],
    },
    {
      id: "environments",
      title: "Environments as directories or workspaces",
      body: [
        "A CLI workspace is another state for the same configuration and backend, and expressions can read the current workspace's name. Workspaces share the backend, its credentials and its access controls, so the Terraform documentation advises against them for separating environments such as staging and production. They suit short-lived copies, such as a stack per branch for testing.",
        "The usual layout is a directory per environment: a small root configuration with its own backend and variables that calls shared modules. Each environment then has its own state, credentials and approvals, and a change reaches production as an edit to the production directory, such as a newer module version, after it has been applied to the environments before it. The cost is a root configuration repeated per environment. HCP Terraform uses the word workspace for something closer to this layout: each of its workspaces has its own configuration, variables, state and permissions.",
      ],
      snippet: {
        lang: "text",
        code: `modules/
  service/
environments/
  staging/
    main.tf
    backend.tf
  production/
    main.tf
    backend.tf`,
      },
      preset: PRESETS.environments,
      focus: ["res:aws_db_parameter_group.api"],
    },
    {
      id: "ci",
      title: "Plan in CI, apply the saved plan",
      body: [
        "In a pipeline, a plan runs for every pull request and its output goes to the reviewers. After the merge, the pipeline saves a plan to a file and applies that file, which carries out exactly the saved actions without planning again. An apply without a saved plan plans again, and anything that changed in the account or in state since the review could add actions nobody reviewed.",
        "A saved plan belongs to the state it was made from. If another run changes the state first, Terraform refuses to apply it as stale and a new plan is needed. The file contains the full configuration and every value in the planned changes, sensitive ones included, in clear text, so the pipeline treats it as a secret. Tools such as Atlantis and HCP Terraform run this plan and apply workflow around pull requests.",
      ],
      snippet: {
        lang: "sh",
        code: `terraform plan -out=tfplan
terraform show -no-color tfplan > plan.txt
terraform apply tfplan`,
      },
      preset: PRESETS.saved,
      focus: ["res:aws_s3_bucket.exports"],
    },
    {
      id: "secrets",
      title: "Secrets in state",
      body: [
        "State stores every attribute of every object, including values marked sensitive, such as a database password passed as an argument or a generated key. Marking a variable or an output sensitive only hides it in plan and apply output. Anyone who can read the state, or a saved plan, can read those values.",
        "The provider can own the secret instead: [[line:manage_master_user_password|manage_master_user_password]] has RDS generate the database password and keep it in Secrets Manager, so neither the configuration nor the state holds it. Where a value has to pass through Terraform, an ephemeral resource can read it and a write-only argument can pass it to the provider, and neither is written to state or to the plan file. Ephemeral resources arrived in Terraform 1.10 and write-only arguments in 1.11. Whatever the state still holds, access to the state bucket is restricted like access to those secrets.",
      ],
      snippet: {
        lang: "hcl",
        code: `ephemeral "aws_secretsmanager_secret_version" "db" {
  secret_id = "api/db-password"
}

resource "aws_db_instance" "api" {
  identifier          = "api"
  engine              = "postgres"
  instance_class      = "db.t4g.micro"
  allocated_storage   = 20
  username            = "api"
  password_wo         = ephemeral.aws_secretsmanager_secret_version.db.secret_string
  password_wo_version = 1
}`,
      },
      preset: PRESETS.secrets,
      focus: ["res:aws_db_instance.reports"],
    },
    {
      id: "opentofu",
      title: "OpenTofu",
      body: [
        "OpenTofu is a fork of Terraform, started in 2023 after HashiCorp moved Terraform from the Mozilla Public License to the Business Source License. It is a Linux Foundation project under the MPL, its command is tofu, and it installs providers and modules from its own registry. The configuration language, the state and the plan and apply model on this page work the same way in both, and moving a configuration means running tofu init and checking that the plan shows no changes.",
        "The two have diverged since. OpenTofu has client-side encryption of state and plan files, variables and locals in backend configuration, a prevent_destroy that accepts an expression, an enabled meta-argument for resources that exist only under a condition, and modules and provider mirrors in OCI registries. Terraform has its own additions, such as Terraform Policy, generally available since 1.17. A configuration that uses one tool's additions runs only with that tool. At the end of 2026 the current releases are Terraform 1.17 and OpenTofu 1.13.",
      ],
      preset: PRESETS.base,
    },
  ],
  related: [{ label: "Terraform cheat sheet", href: "/sheets/terraform/" }],
};
