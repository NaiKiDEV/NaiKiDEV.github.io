export interface Row {
  term: string;
  text: string;
}

export type Action = "create" | "update" | "destroy" | "replace" | "read";

export interface PlanSymbol {
  symbol: string;
  action: Action;
  name: string;
  text: string;
}

export interface Block {
  code: string;
  notes: readonly string[];
}

export const SYMBOLS: readonly PlanSymbol[] = [
  { symbol: "+", action: "create", name: "create", text: "In the configuration, not in state." },
  { symbol: "~", action: "update", name: "update in-place", text: "Changed arguments the provider can update without replacing the object." },
  { symbol: "-", action: "destroy", name: "destroy", text: "In state, no longer in the configuration." },
  { symbol: "-/+", action: "replace", name: "destroy and then create replacement", text: "An argument marked # forces replacement can't be changed in place." },
  { symbol: "+/-", action: "replace", name: "create replacement and then destroy", text: "The same, with create_before_destroy." },
  { symbol: "<=", action: "read", name: "read (data resources)", text: "The data source is read during apply, because an argument is known only then." },
];

export const PLAN_NOTES: readonly string[] = [
  "(known after apply) marks a value the provider computes during apply.",
  "Plan: x to add, y to change, z to destroy counts a replacement in both add and destroy.",
];

export const LIFECYCLE: readonly Row[] = [
  { term: "create_before_destroy", text: "The replacement is created before the old object is destroyed, so both exist for a moment and unique names must differ. Spreads to the resources it depends on and is recorded in state." },
  { term: "prevent_destroy", text: "Any plan that destroys the object fails. Has no effect once the resource block is deleted." },
  { term: "ignore_changes", text: "Listed attributes, or all, are ignored when planning updates but still used on create." },
  { term: "replace_triggered_by", text: "Replaces the object when a referenced managed resource or attribute changes. A plain value goes through terraform_data." },
  { term: "precondition, postcondition", text: "A condition with an error message, checked before planning the object or after applying it. A failed postcondition blocks everything that depends on it." },
];

export const LIFECYCLE_NOTE = "Lifecycle arguments take literal values only, because Terraform reads them while building the graph, before expressions are evaluated.";

export const BLOCKS: readonly Block[] = [
  {
    code: `moved {
  from = aws_instance.web
  to   = module.web.aws_instance.this
}`,
    notes: [
      "Renames the object in state instead of destroying and creating it, across modules and count or for_each keys.",
      "Keep old moved blocks: deleting one makes any state still at the old address plan a destroy. Chain repeated renames.",
    ],
  },
  {
    code: `import {
  to = aws_s3_bucket.logs
  id = "<bucket-name>"
}`,
    notes: [
      "Adopts an existing object during apply. for_each imports many; plan -generate-config-out=generated.tf writes the resource block.",
      "Idempotent, so it can stay as a record of where the object came from.",
    ],
  },
  {
    code: `removed {
  from = aws_instance.legacy
  lifecycle {
    destroy = false
  }
}`,
    notes: ["Drops the object from state and leaves it running; destroy = true destroys it. from takes no instance keys."],
  },
];

export const BLOCKS_NOTE = "These blocks go through plan and review like any other change. state mv, terraform import and state rm change state directly.";

export const STATE: readonly Row[] = [
  { term: "terraform state list", text: "Every address in state." },
  { term: "terraform state show <addr>", text: "The attributes of one object." },
  { term: "terraform state mv <from> <to>", text: "Renames an address. A moved block does the same with a plan." },
  { term: "terraform state rm <addr>", text: "Forgets an object. A removed block does the same with a plan." },
  { term: "terraform state pull", text: "Prints the current state from the backend." },
  { term: "terraform state push <file>", text: "Overwrites the stored state. Refuses another lineage or an older serial unless -force." },
  { term: "terraform force-unlock <lock-id>", text: "Releases a lock left by a run that died." },
  { term: "plan -refresh-only", text: "Writes drift into state without changing infrastructure." },
  { term: "plan -replace=<addr>", text: "Replaces an object that would otherwise update or stay. Use it instead of terraform taint." },
  { term: "plan -target=<addr>", text: "Plans one object and what it depends on. For recovery, not routine runs." },
  { term: "plan -out=tfplan, apply tfplan", text: "Applies exactly the reviewed plan. The file holds sensitive values in plain text." },
];

export const STATE_NOTE = "Every state command that changes state writes a backup first.";

export const BACKEND = `terraform {
  backend "s3" {
    bucket       = "<state-bucket>"
    key          = "network/terraform.tfstate"
    region       = "eu-central-1"
    use_lockfile = true
    encrypt      = true
  }
}`;

export const BACKEND_RULES: readonly string[] = [
  "One backend block per configuration, and it can't use variables, locals or data sources. The rest comes from -backend-config=<file> or key=value at init, credentials from the environment.",
  "use_lockfile writes <key>.tflock next to the state. DynamoDB locking (dynamodb_table) is deprecated. Turn on bucket versioning to recover an overwritten state.",
  "Changing the backend: init -migrate-state copies the state across, -reconfigure starts without it.",
  "State and saved plans hold every attribute, sensitive ones included, in plain text. Ephemeral values and write-only arguments are never stored.",
];

export const CONSTRAINTS: readonly Row[] = [
  { term: "= 1.2.0", text: "Exactly this version; also the meaning with no operator." },
  { term: "!= 1.2.0", text: "Any version but this one." },
  { term: ">= 1.2, < 2.0", text: "A range; conditions separated by commas all apply." },
  { term: "~> 1.2", text: "1.2 or later within 1.x." },
  { term: "~> 1.2.0", text: "1.2.0 or later within 1.2.x." },
];

export const SOURCES: readonly string[] = [
  "Pre-release versions match only an exact constraint.",
  "Registry modules take version. Git sources pin with ?ref= a tag or commit; local paths have no version.",
  ".terraform.lock.hcl records provider versions and checksums, not modules. Commit it; init -upgrade moves within the constraints.",
  "HashiCorp recommends minimum versions in reusable modules and ~> for providers in root modules.",
];

export const LAYOUTS: readonly Row[] = [
  {
    term: "CLI workspaces",
    text: "One configuration and backend, one state per workspace, terraform.workspace in expressions. They share credentials and access, so they suit short-lived copies, not separate environments.",
  },
  {
    term: "A directory per environment",
    text: "Each root configuration has its own backend, credentials and variables, and calls shared modules. The cost is a small root configuration repeated per environment.",
  },
];
