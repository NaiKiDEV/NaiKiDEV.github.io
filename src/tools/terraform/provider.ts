export class Unknown {
  readonly unknown = true;
}

export const UNKNOWN = new Unknown();

export type Value = null | string | number | boolean | Unknown | readonly Value[] | { readonly [key: string]: Value };

export type Attrs = Readonly<Record<string, Value>>;

export interface Edit {
  readonly attr: string;
  readonly label: string;
  next(value: Value): Value;
}

export interface ResourceSchema {
  readonly args: readonly string[];
  readonly blocks?: readonly string[];
  readonly required: readonly string[];
  readonly optionalComputed: readonly string[];
  readonly computed: readonly string[];
  readonly forceNew: readonly string[];
  readonly sensitive?: readonly string[];
  readonly defaults?: Attrs;
  readonly edit?: Edit;
  create(args: Attrs, serial: string): Attrs;
}

export interface DataSchema {
  readonly args: readonly string[];
  readonly blocks?: readonly string[];
  readonly computed: readonly string[];
}

const ACCOUNT = "123456789012";
const REGION = "eu-central-1";

export function hex(seed: string, length: number): string {
  let out = "";
  let h = 2166136261;
  for (let round = 0; out.length < length; round++) {
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i) + round;
      h = Math.imul(h, 16777619) >>> 0;
    }
    out += h.toString(16).padStart(8, "0");
  }
  return out.slice(0, length);
}

function str(v: Value | undefined): string {
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
}

function retag(v: Value): Value {
  const tags = v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Unknown) ? (v as Record<string, Value>) : {};
  if ("team" in tags) {
    const { team: _team, ...rest } = tags;
    return rest;
  }
  return { ...tags, team: "ops" };
}

const RETAG: Edit = { attr: "tags", label: "Change tags", next: retag };

const CLASSES = ["db.t4g.micro", "db.t4g.small", "db.t4g.medium"];

export const RESOURCES: Readonly<Record<string, ResourceSchema>> = {
  aws_vpc: {
    args: ["cidr_block", "default", "tags"],
    required: [],
    optionalComputed: [],
    computed: ["id", "arn"],
    forceNew: ["cidr_block"],
    defaults: { default: false, tags: null },
    edit: RETAG,
    create(args, serial) {
      const id = `vpc-0${hex(`vpc${serial}`, 16)}`;
      return { id, arn: `arn:aws:ec2:${REGION}:${ACCOUNT}:vpc/${id}`, cidr_block: args.cidr_block ?? null };
    },
  },
  aws_security_group: {
    args: ["name", "name_prefix", "description", "vpc_id", "tags"],
    required: [],
    optionalComputed: ["name", "vpc_id"],
    computed: ["id", "arn", "owner_id"],
    forceNew: ["name", "name_prefix", "description", "vpc_id"],
    defaults: { description: "Managed by Terraform", tags: null },
    edit: RETAG,
    create(args, serial) {
      const id = `sg-0${hex(`sg${serial}`, 16)}`;
      const name = str(args.name) || `${str(args.name_prefix) || "terraform-"}${hex(`sgn${serial}`, 20)}`;
      return { id, arn: `arn:aws:ec2:${REGION}:${ACCOUNT}:security-group/${id}`, owner_id: ACCOUNT, name };
    },
  },
  aws_db_parameter_group: {
    args: ["name", "name_prefix", "family", "description", "tags"],
    blocks: ["parameter"],
    required: ["family"],
    optionalComputed: ["name"],
    computed: ["id", "arn"],
    forceNew: ["name", "name_prefix", "family", "description"],
    defaults: { description: "Managed by Terraform", tags: null, parameter: null },
    edit: RETAG,
    create(args, serial) {
      const name = str(args.name) || `${str(args.name_prefix) || "terraform-"}${hex(`pg${serial}`, 26)}`;
      return { id: name, name, arn: `arn:aws:rds:${REGION}:${ACCOUNT}:pg:${name}` };
    },
  },
  aws_db_instance: {
    args: [
      "identifier", "engine", "engine_version", "instance_class", "allocated_storage", "storage_type", "username", "password", "db_name",
      "manage_master_user_password", "parameter_group_name", "vpc_security_group_ids", "skip_final_snapshot", "deletion_protection",
      "storage_encrypted", "backup_retention_period", "multi_az", "apply_immediately", "tags",
    ],
    required: ["instance_class"],
    optionalComputed: ["identifier", "engine_version", "parameter_group_name", "vpc_security_group_ids", "storage_type", "backup_retention_period", "multi_az"],
    computed: ["id", "arn", "address", "endpoint"],
    forceNew: ["engine", "db_name", "username", "storage_encrypted"],
    sensitive: ["password"],
    defaults: { storage_type: "gp2", backup_retention_period: 0, multi_az: false, storage_encrypted: false, skip_final_snapshot: false, deletion_protection: false, tags: null },
    edit: { attr: "instance_class", label: "Change instance class", next: (v) => CLASSES[(CLASSES.indexOf(str(v)) + 1) % CLASSES.length] ?? "db.t4g.micro" },
    create(args, serial) {
      const identifier = str(args.identifier) || `terraform-${hex(`dbi${serial}`, 26)}`;
      const address = `${identifier}.c${hex(`dba${serial}`, 11)}.${REGION}.rds.amazonaws.com`;
      return {
        id: `db-${hex(`db${serial}`, 26).toUpperCase()}`,
        identifier,
        arn: `arn:aws:rds:${REGION}:${ACCOUNT}:db:${identifier}`,
        address,
        endpoint: `${address}:5432`,
        engine_version: args.engine_version ?? "17.6",
        parameter_group_name: args.parameter_group_name ?? `default.${str(args.engine) || "postgres"}17`,
        vpc_security_group_ids: args.vpc_security_group_ids ?? [],
      };
    },
  },
  aws_s3_bucket: {
    args: ["bucket", "bucket_prefix", "force_destroy", "tags"],
    required: [],
    optionalComputed: ["bucket"],
    computed: ["id", "arn", "bucket_domain_name"],
    forceNew: ["bucket", "bucket_prefix"],
    defaults: { force_destroy: false, tags: null },
    edit: RETAG,
    create(args, serial) {
      const bucket = str(args.bucket) || `${str(args.bucket_prefix) || "terraform-"}${hex(`s3${serial}`, 26)}`;
      return { id: bucket, bucket, arn: `arn:aws:s3:::${bucket}`, bucket_domain_name: `${bucket}.s3.amazonaws.com` };
    },
  },
  aws_cloudwatch_log_group: {
    args: ["name", "name_prefix", "retention_in_days", "tags"],
    required: [],
    optionalComputed: ["name"],
    computed: ["id", "arn"],
    forceNew: ["name", "name_prefix"],
    defaults: { retention_in_days: 0, tags: null },
    edit: { attr: "retention_in_days", label: "Change retention", next: (v) => (v === 90 ? 30 : 90) },
    create(args, serial) {
      const name = str(args.name) || `${str(args.name_prefix) || "terraform-"}${hex(`lg${serial}`, 26)}`;
      return { id: name, name, arn: `arn:aws:logs:${REGION}:${ACCOUNT}:log-group:${name}` };
    },
  },
  aws_iam_policy: {
    args: ["name", "name_prefix", "description", "path", "policy", "tags"],
    required: ["policy"],
    optionalComputed: ["name"],
    computed: ["id", "arn", "policy_id"],
    forceNew: ["name", "name_prefix", "description"],
    defaults: { path: "/", description: null, tags: null },
    edit: RETAG,
    create(args, serial) {
      const name = str(args.name) || `${str(args.name_prefix) || "terraform-"}${hex(`ip${serial}`, 26)}`;
      const arn = `arn:aws:iam::${ACCOUNT}:policy/${name}`;
      return { id: arn, arn, name, policy_id: `ANPA${hex(`ipid${serial}`, 17).toUpperCase()}` };
    },
  },
};

export const DATA: Readonly<Record<string, DataSchema>> = {
  aws_vpc: { args: ["id", "default", "tags", "cidr_block"], computed: ["id", "arn", "cidr_block"] },
  aws_iam_policy_document: { args: ["version"], blocks: ["statement"], computed: ["id", "json"] },
};

export function isMap(v: Value | undefined): v is { readonly [key: string]: Value } {
  return v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Unknown);
}

export function hasUnknown(v: Value | undefined): boolean {
  if (v instanceof Unknown) return true;
  if (Array.isArray(v)) return v.some(hasUnknown);
  if (isMap(v)) return Object.values(v).some(hasUnknown);
  return false;
}

export function policyJson(args: Attrs): string {
  const statements = Array.isArray(args.statement) ? (args.statement as Value[]) : [];
  const one = (v: Value | undefined): Value => (Array.isArray(v) && v.length === 1 ? (v[0] ?? null) : (v ?? null));
  const out = statements.filter(isMap).map((s) => {
    const o: Record<string, unknown> = {};
    if (typeof s.sid === "string") o.Sid = s.sid;
    o.Effect = typeof s.effect === "string" ? s.effect : "Allow";
    if (s.actions) o.Action = one(s.actions);
    if (s.resources) o.Resource = one(s.resources);
    const principals = Array.isArray(s.principals) ? s.principals.filter(isMap) : [];
    if (principals.length) {
      const p: Record<string, unknown> = {};
      for (const pr of principals) p[str(pr.type)] = one(pr.identifiers);
      o.Principal = p;
    }
    return o;
  });
  return JSON.stringify({ Version: str(args.version) || "2012-10-17", Statement: out });
}
